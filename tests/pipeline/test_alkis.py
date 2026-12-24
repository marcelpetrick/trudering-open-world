# SPDX-License-Identifier: GPL-3.0-or-later
"""ALKIS street surfaces (REQ-032)."""

import gzip
import json
import struct
from itertools import pairwise
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Point, box

from pipeline import RADIUS, E, N
from pipeline.alkis import read_parcels, street_records
from pipeline.roads import build_layers, decode, lane_clearance, parcel_medians
from pipeline.trees import TREE_FIELDS
from tests.pipeline.test_roads import road, section

WORLD = Path(__file__).resolve().parents[2] / "web/public/world/turnerschule"
# A lane may leave the asphalt for at most this many metres in a row.
MAX_OFF_ASPHALT_RUN = 2
# Schneiderhofstraße passes under the railway in a mapped tunnel (OSM way 206575917),
# which the world does not draw.
UNDERPASS = Point(244, -699)
# A road cross-section starts on the OSM centreline and runs outwards on a tagged side.
# The final three columns are the distance to the parcel, the sidewalk width and
# the capped half width from the OSM way.
SECTIONS = [
    ((-269.7794, 941.4449), (0.808709, -0.588209), 2.8049, 1.8, 2.85),  # Am Vogelsang
    ((598.449, 599.5369), (-0.579882, -0.814700), 3.4796, 2.0, 3.2),  # Von-Erckert-Straße
    ((771.9538, 610.7487), (-0.548844, -0.835925), 4.2381, 1.8, 2.9),  # Dresselstraße
    ((547.446, 605.7722), (0.783986, -0.620779), 4.9859, 2.0, 3.2),  # In der Heuluss
    ((257.2514, 565.4098), (-0.544826, -0.838549), 4.4135, 2.0, 3.2),  # Togostraße
    ((307.3123, 624.9693), (0.963296, -0.268442), 4.4532, 1.8, 3.2),  # Sansibarstraße
    ((377.3943, 872.7813), (-0.530481, -0.847697), 4.5003, 1.8, 2.9),  # Windhuker Straße
    ((416.1133, 725.1473), (-0.546748, -0.837297), 4.6273, 1.8, 2.9),  # Tsingtauer Straße
    ((328.4529, 374.741), (0.538215, 0.842807), 4.0650, 1.8, 2.95),  # Graf-Spee-Platz
    ((471.7352, 404.6772), (0.522659, -0.852542), 5.5804, 1.8, 2.9),  # Niobestraße
]


def test_two_parcels_make_one_rounded_junction_with_sidewalks():
    parcels = [box(-30, -5, 30, 5), box(-5, 5, 5, 30)]
    ways = [
        road(1, [(-30, 0), (0, 0), (30, 0)], [1, 2, 3], sidewalk="both"),
        road(2, [(0, 0), (0, 30)], [2, 4], sidewalk="both"),
    ]
    layers = build_layers(ways, box(-30, -30, 30, 30), parcels=shapely.union_all(parcels))
    assert layers.carriageway.geom_type == "Polygon"
    assert section(layers.carriageway, [(-20, -6), (-20, 6)]) == 5.8
    assert section(layers.raised, [(-20, -6), (-20, 6)]) == 3.6
    assert layers.carriageway.covers(Point(4, 4))
    assert not layers.carriageway.covers(Point(4.5, 4.5))
    assert layers.carriageway.intersection(layers.raised).area == 0
    assert shapely.union_all(
        [layers.carriageway, layers.raised, layers.flat_verge]
    ).area == pytest.approx(850, abs=0.1)
    assert len(layers.carriageway.interiors) == 0


def district_archive(path, features, *, kind=5):
    """Write the polygon and UTF-8 dBASE records used by the district exports."""
    dbf = bytearray(32)
    struct.pack_into("<BIHH", dbf, 3, 0, len(features), 97, 49)
    for name in (b"nutzart", b"bez"):
        field = bytearray(32)
        field[: len(name)] = name
        field[11], field[16] = ord("C"), 24
        dbf.extend(field)
    dbf.extend(b"\r")
    shp = bytearray(100)
    struct.pack_into(">i", shp, 0, 9994)
    struct.pack_into("<ii", shp, 28, 1000, kind)
    for index, (use, label, rings) in enumerate(features, 1):
        dbf.extend(b" " + use.encode("utf-8").ljust(24) + label.encode("utf-8").ljust(24))
        xy = [(E + x, N - z) for ring in rings for x, z in ring.coords]
        xs, ys = zip(*xy, strict=True)
        record = struct.pack("<i4dii", 5, min(xs), min(ys), max(xs), max(ys), len(rings), len(xs))
        starts = [sum(len(ring.coords) for ring in rings[:i]) for i in range(len(rings))]
        record += struct.pack(f"<{len(starts)}i", *starts)
        record += struct.pack(f"<{2 * len(xy)}d", *(v for point in xy for v in point))
        shp += struct.pack(">ii", index, len(record) // 2) + record
    struct.pack_into(">i", shp, 24, len(shp) // 2)
    with ZipFile(path, "w") as archive:
        archive.writestr("Nutzung.dbf", dbf)
        archive.writestr("Nutzung.shp", shp)


def test_district_zips_select_utf8_road_uses_and_clip_the_union(tmp_path):
    district_archive(
        tmp_path / "tn_09162.zip",
        [
            ("Straßenverkehr", "", [box(-8, -2, 1, 2).exterior, box(-4, -1, -3, 1).exterior]),
            ("Platz", "Sportplatz", [box(2, 2, 4, 4).exterior]),
            ("Weg", "", [box(-2, 2, -1, 4).exterior]),
            ("Straßenverkehr", "", [box(80, 80, 84, 84).exterior]),
        ],
    )
    district_archive(
        tmp_path / "tn_09184.zip",
        [
            ("Platz", "Verkehrsplatz", [box(1, -2, 6, 2).exterior]),
            ("Platz", "Fußgängerzone", [box(-2, -4, -1, -2).exterior]),
            ("Platz", "Marktplatz", [box(1, 2, 4, 4).exterior]),
        ],
    )

    shape = read_parcels(tmp_path, box(-5, -5, 5, 5))
    assert shape.equals(box(-5, -2, 5, 2).difference(box(-4, -1, -3, 1)))
    assert shape.area == 38
    axis = road(3, [(2, 0), (2, 5)], [1, 2]).line
    with_square = read_parcels(tmp_path, box(-5, -5, 5, 5), street_axes=[axis])
    assert with_square.equals(shape.union(box(1, 2, 4, 4)))


def test_deleted_dbase_records_are_skipped(tmp_path):
    path = tmp_path / "tn_09162.zip"
    square = box(0, 0, 1, 1).exterior
    district_archive(path, [("Straßenverkehr", "", [square]), ("Straßenverkehr", "", [square])])
    with ZipFile(path) as archive:
        dbf = bytearray(archive.read("Nutzung.dbf"))
    assert list(street_records(bytes(dbf))) == [
        (1, ("Straßenverkehr", True)),
        (2, ("Straßenverkehr", True)),
    ]
    first_record = struct.unpack_from("<H", dbf, 8)[0]
    dbf[first_record] = ord("*")
    assert list(street_records(bytes(dbf))) == [(2, ("Straßenverkehr", True))]


def test_archive_rejects_a_non_polygon_shapefile(tmp_path):
    district_archive(tmp_path / "tn_09162.zip", [], kind=3)
    with pytest.raises(ValueError, match=r"tn_09162.zip: expected a Polygon shapefile"):
        read_parcels(tmp_path, box(-5, -5, 5, 5))


def test_left_sidewalk_and_explicit_no_retain_only_the_mapped_path_on_the_right():
    street = road(1, [(-20, 0), (20, 0)], [1, 2], sidewalk="left", **{"sidewalk:right": "no"})
    mapped_path = road(2, [(-20, 5), (5, 5)], [3, 4], highway="footway", footway="sidewalk")
    parcel = box(-20, -5, 20, 5)
    layers = build_layers([street, mapped_path], box(-30, -30, 30, 30), parcels=parcel)
    assert layers.carriageway.boundary.distance(Point(0, -2.9)) == pytest.approx(0)
    assert layers.paving.covers(Point(0, -4))
    assert layers.paving.covers(Point(0, 5))
    assert not layers.paving.covers(Point(10, 4))
    assert layers.flat_verge.covers(Point(10, 4))


def test_a_parcel_without_a_mapped_road_remains_a_continuous_surface():
    parcel = box(-10, -5, 10, 5)
    layers = build_layers([], box(-12, -6, 12, 6), parcels=parcel)
    assert layers.carriageway.equals(parcel)
    assert layers.raised.is_empty
    assert layers.flat_verge.is_empty


def test_unrelated_axes_do_not_remove_a_parcel_or_its_mapped_service_area():
    street = road(1, [(-20, 17), (20, 17)], [1, 2], sidewalk="no")
    pad = road(
        7,
        [(-9, -4), (9, -4), (9, 4), (-9, 4), (-9, -4)],
        [3, 4, 5, 6, 3],
        highway="service",
        area="yes",
    )
    street_parcel = box(-25, 12, 25, 22)
    service_parcel = box(-10, -5, 10, 5)
    unmapped_parcel = box(-30, -5, -25, 5)
    parcels = shapely.union_all([street_parcel, service_parcel, unmapped_parcel])
    layers = build_layers([street, pad], box(-50, -24, 50, 24), parcels=parcels)
    assert layers.carriageway.intersection(service_parcel).area == 144
    assert layers.flat_verge.intersection(service_parcel).area == 56
    assert layers.carriageway.intersection(unmapped_parcel).area == 50
    assert section(layers.carriageway, [(0, 12), (0, 22)]) == pytest.approx(5.8)


def test_sidewalk_leaves_clearance_for_the_existing_osm_lane():
    street = road(1, [(-20, 0), (20, 0)], [1, 2], sidewalk="both")
    parcel = box(-25, -2.8, 25, 4)
    layers = build_layers([street], box(-30, -30, 30, 30), parcels=parcel)
    assert layers.carriageway.covers(Point(0, -1.35))
    assert layers.carriageway.boundary.distance(Point(0, -1.55)) == pytest.approx(0)
    assert layers.carriageway.boundary.distance(Point(0, 2.2)) == pytest.approx(0)
    assert layers.carriageway.intersection(layers.raised).area == 0


@pytest.fixture(scope="module")
def asphalt_index():
    _, meshes, _ = decode(gzip.decompress((WORLD / "roads.bin.gz").read_bytes()))
    return shapely.STRtree(
        [
            triangle
            for mesh in meshes
            if mesh.material == "asphalt"
            for triangle in shapely.polygons(
                mesh.xz()[mesh.indices[mesh.across[mesh.indices[:, 0], 1] > 0]]
            )
        ]
    )


def test_alkis_carriageway_edges_in_the_shipped_mesh(asphalt_index):
    errors = []
    for (x, z), (dx, dz), boundary, sidewalk, cap in SECTIONS:
        line = LineString([(x, z), (x + dx * 20, z + dz * 20)])
        hits = asphalt_index.query(line, predicate="intersects")
        asphalt = shapely.union_all(asphalt_index.geometries[hits])
        parts = shapely.get_parts(asphalt.intersection(line))
        along = max(part.length for part in parts if part.distance(Point(x, z)) < 0.001)
        errors.append(abs(along - min(boundary - sidewalk, cap)))
    print(f"Ten ALKIS edge errors in metres: {[round(error, 3) for error in errors]}")
    assert max(errors) <= 1


@pytest.mark.parametrize(("x", "z"), [(-76.3, -94.6), (126, -289), (-175, -123)])
def test_asphalt_triangles_at_the_three_capture_junctions_do_not_overlap(asphalt_index, x, z):
    window = box(x - 20, z - 20, x + 20, z + 20)
    hits = asphalt_index.geometries[asphalt_index.query(window)]
    pieces = shapely.intersection(hits, window)
    assert shapely.area(pieces).sum() == pytest.approx(
        shapely.union_all(pieces).area, rel=0, abs=1e-6
    )


def test_osm_lanes_in_the_slice_stay_on_the_shipped_asphalt(asphalt_index):
    graph = json.loads((WORLD / "roadgraph.json").read_text(encoding="utf-8"))
    circle = Point(0, 0).buffer(RADIUS, quad_segs=64)
    long_runs = []
    for name, lanes in [
        ("lanes", [lane for lane in graph["lanes"] if "j" not in lane]),
        ("lanes and junction curves", graph["lanes"]),
    ]:
        xy = np.array([value for lane in lanes for value in lane["p"]]).reshape(-1, 2)
        points = shapely.points(xy * graph["unit"])
        points = points[shapely.covers(circle, points)]
        on_asphalt = np.unique(asphalt_index.query(points, predicate="intersects")[0]).size
        missed = len(points) - on_asphalt
        print(f"{name}: {missed}/{len(points)} vertices off asphalt")
        assert missed * 100 < len(points)
    for lane in graph["lanes"]:
        path = LineString(np.array(lane["p"]).reshape(-1, 2) * graph["unit"]).intersection(circle)
        pavement = shapely.union_all(asphalt_index.geometries[asphalt_index.query(path)])
        for part in shapely.get_parts(path.difference(pavement)):
            if part.length > MAX_OFF_ASPHALT_RUN:
                middle = part.interpolate(0.5, normalized=True)
                long_runs.append((round(part.length, 2), round(middle.x), round(middle.y)))
    print(f"Continuous off-asphalt runs over {MAX_OFF_ASPHALT_RUN} m: {long_runs}")
    # Only lanes that leave the drawn road may run off it: the mapped tunnel is not drawn.
    assert all(UNDERPASS.distance(Point(x, z)) < 10 for _, x, z in long_runs)


def test_wasserturmstrasse_transect_keeps_the_paved_side_street_connection(asphalt_index):
    # This transect starts at the junction node and runs within 1.1° of the Wasserturmstraße
    # axis, so it measures the side-street mouth lengthwise, not a road width. The DOP40
    # photo shows the same flared mouth; from 20 m into the side street the asphalt is 4.43 m wide.
    origin = np.array([287.210112, -204.120603])
    normal = np.array([-0.44059647, 0.89770527])
    transect = LineString([origin - normal * 10, origin + normal * 30])
    pavement = shapely.union_all(asphalt_index.geometries[asphalt_index.query(transect)])
    spans = shapely.get_parts(shapely.line_merge(pavement.intersection(transect)))
    (connected,) = [span for span in spans if span.distance(Point(origin)) < 0.001]
    assert connected.length == pytest.approx(25, abs=0.25)


def test_carriageway_and_flat_verge_do_not_overlap_in_the_shipped_mesh(asphalt_index):
    _, meshes, _ = decode(gzip.decompress((WORLD / "roads.bin.gz").read_bytes()))
    grass = np.concatenate(
        [
            shapely.polygons(mesh.xz()[mesh.indices[(mesh.lifts[mesh.indices] == 30).all(axis=1)]])
            for mesh in meshes
            if mesh.material == "grass"
        ]
    )
    verts, asphalt = asphalt_index.query(grass, predicate="intersects")
    area = shapely.area(shapely.intersection(grass[verts], asphalt_index.geometries[asphalt]))
    print(f"Coplanar asphalt and verge intersections: {(area > 1e-10).sum()}, {area.sum():.6f} m²")
    assert area.max(initial=0) < 1e-10


def test_signal_poles_in_the_slice_stand_half_a_metre_apart():
    signals = json.loads((WORLD / "streetlife.json").read_text(encoding="utf-8"))["signals"]
    poles = np.array([(head["x"], head["z"]) for head in signals])
    gaps = np.hypot(*(poles[:, None] - poles[None]).transpose(2, 0, 1))
    np.fill_diagonal(gaps, np.inf)
    print(f"Closest signal poles: {gaps.min():.4f} m apart")
    assert gaps.min() >= 0.5


def test_every_signal_approach_in_the_slice_has_one_stop_bar_and_one_car_head():
    document = json.loads((WORLD / "streetlife.json").read_text(encoding="utf-8"))
    bars = [mark for mark in document["markings"] if mark["w"] == 0.5 and "d" not in mark]
    heads = [head for head in document["signals"] if head["kind"] == "car"]
    print(f"{len(document['signalApproaches'])} approaches, {len(bars)} bars, {len(heads)} heads")
    assert len(bars) == len(heads) == len(document["signalApproaches"]) > 0


@pytest.mark.parametrize(("kind", "width"), [("hedges", 0.8), ("fences", 0.05)])
def test_hedge_and_fence_footprints_in_the_slice_clear_the_shipped_asphalt(
    asphalt_index, kind, width
):
    rows = json.loads((WORLD / "streetlife.json").read_text(encoding="utf-8"))[kind]
    overlaps = []
    for row in rows:
        footprint = shapely.union_all(
            [LineString(pair).buffer(width / 2, cap_style="flat") for pair in pairwise(row["p"])]
        )
        pavement = shapely.union_all(asphalt_index.geometries[asphalt_index.query(footprint)])
        overlaps.append(footprint.intersection(pavement).area)
    print(f"{kind}: {sum(area > 0.01 for area in overlaps)}/{len(rows)} overlap the asphalt")
    assert max(overlaps) <= 0.01


def test_tree_trunks_in_the_slice_stand_half_a_metre_clear_of_the_shipped_road(asphalt_index):
    trees = np.frombuffer((WORLD / "trees.bin").read_bytes(), dtype=TREE_FIELDS)
    trunks = shapely.points(np.column_stack((trees["x"], trees["z"])) / 10)
    near = np.unique(asphalt_index.query(trunks, predicate="dwithin", distance=0.5)[0])
    print(f"Tree trunks within 0.5 m of the road: {near.size}/{trunks.size}")
    assert near.size == 0


def test_street_name_posts_in_the_slice_clear_the_shipped_asphalt(asphalt_index):
    signs = json.loads((WORLD / "signs.json").read_text(encoding="utf-8"))["signs"]
    manifest = json.loads((WORLD / "manifest.json").read_text(encoding="utf-8"))
    points = shapely.points([(sign["x"], sign["z"]) for sign in signs])
    assert len(points) == manifest["counts"]["signs"]
    assert asphalt_index.query(points, predicate="intersects").size == 0


def test_only_drivable_ways_reserve_lane_clearance():
    street = road(1, [(-30, 0), (30, 0)], [1, 3])
    footway = road(2, [(0, -10), (0, 10)], [5, 6], highway="footway")
    assert lane_clearance([footway]).is_empty
    assert lane_clearance([footway, street]).equals(lane_clearance([street]))
    assert lane_clearance([street]).area == pytest.approx(186, abs=0.01)


def test_a_two_way_dual_carriageway_tag_makes_no_median():
    street = road(1, [(-30, 0), (30, 0)], [1, 3], dual_carriageway="yes", name="Truderinger Str.")
    median = parcel_medians([street], {}, [])
    assert median.geom_type == "Polygon"
    assert median.is_empty


def test_a_driveway_into_a_parcel_street_keeps_the_tight_driveway_corner():
    parcels = shapely.union_all([box(-30, -5, 30, 5), box(-5, 5, 5, 30)])
    street = road(1, [(-30, 0), (0, 0), (30, 0)], [1, 2, 3], sidewalk="both")
    side = road(2, [(0, 0), (0, 30)], [2, 4], sidewalk="both", highway="service")
    driveway = road(2, [(0, 0), (0, 30)], [2, 4], highway="service", service="driveway")
    area = box(-30, -30, 30, 30)
    service = build_layers([street, side], area, parcels=parcels).carriageway
    layers = build_layers([street, driveway], area, parcels=parcels)
    # A service road fills the corner to (3.5, 3.5); a driveway is a minor junction and
    # its corner ends before (3, 3).
    assert service.covers(Point(3.5, 3.5))
    assert layers.carriageway.geom_type == "Polygon"
    assert layers.carriageway.covers(Point(2.5, 2.5))
    assert not layers.carriageway.covers(Point(3, 3))
    assert layers.carriageway.area == pytest.approx(338.28, abs=0.01)


def test_a_narrow_parcel_replaces_the_whole_legacy_stretch():
    street = road(1, [(-20, 0), (20, 0)], [1, 2], sidewalk="both")
    parcel = box(-15, -2, 15, 2)
    layers = build_layers([street], box(-30, -30, 30, 30), parcels=parcel)
    assert not layers.carriageway.covers(Point(0, 2.5))
    assert not layers.carriageway.covers(Point(0, -2.5))
    assert section(layers.carriageway, [(18, -6), (18, 6)]) == 5.4
    assert layers.carriageway.geom_type == "Polygon"


def test_a_detached_sidewalk_outside_the_parcel_keeps_its_grass_gap():
    street = road(1, [(-20, 0), (20, 0)], [1, 2], sidewalk="separate")
    path = road(2, [(-18, 7.1), (18, 7.1)], [3, 4], highway="footway", footway="sidewalk")
    parcel = box(-20, -5, 20, 5)
    layers = build_layers([street, path], box(-30, -30, 30, 30), parcels=parcel)
    assert layers.verge.union(layers.flat_verge).covers(Point(0, 5))
    assert layers.paving.covers(Point(0, 7.1))
    assert not layers.paving.covers(Point(0, 5.3))


def test_dual_carriageway_keeps_the_median_open_at_a_cross_street():
    tags = {"highway": "primary", "lanes": "2", "oneway": "yes", "name": "B 304"}
    east = road(1, [(-30, 4), (0, 4), (30, 4)], [1, 8, 2], dual_carriageway="yes", **tags)
    west = road(2, [(30, -4), (0, -4), (-30, -4)], [3, 7, 4], dual_carriageway="yes", **tags)
    crossing = road(3, [(0, -15), (0, -4), (0, 4), (0, 15)], [5, 7, 8, 6])
    layers = build_layers(
        [east, west, crossing], box(-40, -20, 40, 20), parcels=box(-30, -10, 30, 10)
    )
    assert layers.verge.union(layers.flat_verge).covers(Point(15, 0))
    assert layers.verge.covers(Point(4, 0.5))
    assert layers.carriageway.covers(Point(0, 0))
    assert layers.carriageway.covers(Point(15, 4))
    assert layers.carriageway.covers(Point(15, -4))
    assert layers.verge.intersection(layers.carriageway).area == 0


def test_wide_road_parcel_keeps_two_lanes_sidewalks_and_grass():
    street = road(1, [(-20, 0), (20, 0)], [1, 2], lanes="2", sidewalk="both")
    parcel = box(-20, -9, 20, 9)
    layers = build_layers([street], box(-30, -30, 30, 30), parcels=parcel)
    assert section(layers.carriageway, [(0, -9), (0, 9)]) == 5.8
    assert section(layers.paving, [(0, -9), (0, 9)]) == pytest.approx(3.3)
    assert section(layers.flat_verge, [(0, -9), (0, 9)]) == pytest.approx(8.6)


def test_tagged_roadside_parking_uses_the_space_before_the_sidewalk():
    street = road(
        1,
        [(-20, 0), (20, 0)],
        [1, 2],
        width="5",
        sidewalk="right",
        **{"parking:right": "street_side", "parking:right:width": "2"},
    )
    parcel = box(-20, -9, 20, 9)
    layers = build_layers([street], box(-30, -30, 30, 30), parcels=parcel)
    assert section(layers.carriageway, [(0, -9), (0, 9)]) == 5.4
    assert section(layers.parking, [(0, -9), (0, 9)]) == 2
    assert layers.paving.covers(Point(0, 5))
    assert layers.flat_verge.covers(Point(0, 7))
    assert layers.flat_verge.covers(Point(0, -3))


def test_street_life_uses_the_shipped_road_surfaces(asphalt_index):
    data = json.loads((WORLD / "streetlife.json").read_text(encoding="utf-8"))
    for mark in data["markings"]:
        if mark["w"] != 0.5 and mark.get("d") not in ([0.5, 0.5], [0.5, 0.2]):
            continue
        line = LineString(mark["p"])
        pavement = shapely.union_all(asphalt_index.geometries[asphalt_index.query(line)])
        assert line.difference(pavement).length <= 0.10

    signals = [Point(light["x"], light["z"]) for light in data["signals"]]
    points = signals + [Point(stop["x"], stop["z"]) for stop in data["busStops"]]
    for key in ("lamps", "signs", "benches", "bins", "bollards"):
        points.extend(Point(record[:2]) for record in data[key])
    points.extend(Point(trap["camera"]) for trap in data["speedTraps"])
    assert asphalt_index.query(points, predicate="intersects").size == 0
    assert all(
        signal.distance(asphalt_index.geometries[asphalt_index.nearest(signal)]) <= 1.5
        for signal in signals
    )
