# SPDX-License-Identifier: GPL-3.0-or-later
"""Road surfaces (REQ-017) on the six fixtures of the requirement and the encoded mesh."""

import json
import math
import struct
from pathlib import Path

import numpy as np
import pytest
import shapely
from rasterio.warp import transform
from shapely.geometry import LineString, Point, box

from pipeline import E, N, roads
from pipeline.rasters import Terrain
from pipeline.roads import (
    KERB_HEIGHT,
    MITRE_LIMIT,
    PAINT_LIFT,
    ROAD_LIFT,
    TILE,
    Arm,
    Ground,
    Mesh,
    SurfaceHeight,
    Way,
    build_layers,
    corner,
    decode,
    encode,
    mesh_layers,
    read_ways,
)
from tests.pipeline.test_build import way as osm_way

AREA = Point(0, 0).buffer(1000)


def flat(height_cm=1000, size=21, x_min=-20.0, z_min=-20.0):
    return Ground(np.full((size, size), height_cm, dtype="<u2"), x_min, z_min, 2.0)


def road(ident, coords, nodes, **tags):
    tags.setdefault("highway", "residential")
    return Way(ident, tags, tuple(nodes), LineString(coords))


def section(polygon, line):
    """Length of the straight line inside the polygon."""
    return round(polygon.intersection(LineString(line)).length, 6)


# Ground: the same triangles as the drawn terrain.


def test_ground_uses_the_triangles_of_the_terrain_mesh():
    # 3 x 2 vertices, 2 m apart; the same fixture as tests/unit/terrainHeight.test.ts.
    grid = np.array([[100, 200, 300], [500, 900, 700]], dtype="<u2")
    ground = Ground(grid, -2.0, 10.0, 2.0)
    # Bilinear would give 4.25; the diagonal from south-west to north-east gives 3.5.
    assert ground.heights(np.array([-1.0]), np.array([11.0])).tolist() == [3.5]
    # North-west triangle and south-east triangle on both sides of that diagonal.
    assert ground.heights(np.array([-1.5, -0.5]), np.array([10.5, 11.5])).tolist() == [
        pytest.approx(1.0 + 0.25 * 1 + 0.25 * 4),
        pytest.approx(9 + 0.25 * (5 - 9) + 0.25 * (2 - 9)),
    ]
    assert ground.heights(np.array([2.0, 50.0]), np.array([12.0, -50.0])).tolist() == [7.0, 3.0]


def test_ground_of_a_terrain_uses_the_world_grid():
    terrain = Terrain(500, np.zeros((1101, 1101), dtype="<u2"))
    ground = Ground.of(terrain)
    assert (ground.x_min, ground.z_min, ground.step) == (-1100, -1100, 2)


# Junction corners: the mitre limit of 2.


def test_a_right_angle_bend_gets_the_mitre_corner():
    # Arms leave the node to the east and to the south (+z). The gap is the outer side.
    east, south = Arm((1.0, 0.0), 3.0, 3.0, True), Arm((0.0, 1.0), 3.0, 3.0, True)
    fill = corner((0.0, 0.0), south, east)
    assert sorted(shapely.get_coordinates(fill.exterior)[:-1].tolist()) == [
        [-3.0, -3.0],
        [-3.0, 0.0],
        [0.0, -3.0],
        [0.0, 0.0],
    ]
    assert math.hypot(3, 3) / 3 <= MITRE_LIMIT


def test_a_sharp_bend_beyond_the_mitre_limit_is_bevelled():
    # The arms are 30 degrees apart: the mitre would be 1 / sin(15 deg) = 3.86 widths long.
    angle = math.radians(30)
    a, b = Arm((1.0, 0.0), 2.0, 2.0, True), Arm((math.cos(angle), math.sin(angle)), 2.0, 2.0, True)
    fill = corner((0.0, 0.0), b, a)
    points = shapely.get_coordinates(fill.exterior)[:-1]
    assert len(points) == 3
    assert sorted(np.round(points, 6).tolist()) == sorted(
        np.round([[0, 0], [0, -2], [-2 * math.sin(angle), 2 * math.cos(angle)]], 6).tolist()
    )


def test_the_mitre_is_kept_just_below_the_limit_and_bevelled_just_above():
    def fill_points(gap_degrees):
        turn = math.radians(360 - gap_degrees)
        a = Arm((1.0, 0.0), 1.0, 1.0, True)
        b = Arm((math.cos(turn), math.sin(turn)), 1.0, 1.0, True)
        return len(shapely.get_coordinates(corner((0.0, 0.0), b, a).exterior)) - 1

    # The mitre ratio is 1 / cos(gap / 2 - 90 deg): exactly 2 at a gap of 300 deg.
    assert fill_points(299) == 4
    assert fill_points(301) == 3


def test_parallel_arms_need_no_fill():
    a, b = Arm((1.0, 0.0), 2.0, 2.0, True), Arm((-1.0, 0.0), 2.0, 2.0, True)
    assert corner((0.0, 0.0), a, b) is None


# Fixture 1: residential T-junction.


def t_junction(**side_tags):
    main = road(1, [(-60, 0), (0, 0), (60, 0)], [1, 2, 3], width="6")
    side = road(2, [(0, 0), (0, 60)], [2, 4], **side_tags)
    return build_layers([main, side], AREA)


def test_t_junction_uses_the_tagged_and_the_default_width():
    layers = t_junction()
    carriageway = layers.carriageway
    assert carriageway.geom_type == "Polygon"
    assert section(carriageway, [(-40, -20), (-40, 20)]) == 6.0
    assert section(carriageway, [(-20, 40), (20, 40)]) == 5.4
    assert carriageway.contains(Point(0, 2.9))
    # The inner corners are filled by the arms, with no gap at the junction.
    assert carriageway.contains(box(-2.7, -3, 2.7, 3))


def test_a_t_junction_with_sidewalks_has_kerbs_on_both_roads():
    layers = t_junction(sidewalk="both")
    # The side road has 1.8 m strips on both sides; the main road has none.
    assert section(layers.paving, [(-20, 40), (20, 40)]) == pytest.approx(3.6 - 2 * 0.15)
    assert section(layers.kerb, [(-20, 40), (20, 40)]) == pytest.approx(0.3)
    assert section(layers.paving, [(-40, -20), (-40, 20)]) == 0
    # The strips stop at the carriageway of the main road.
    assert layers.paving.intersection(layers.carriageway).area == 0


# Fixture 2: skew junction.


def test_skew_junction_joins_into_one_asphalt_polygon():
    # Arms at 0, 45 and 135 degrees: the gap from 135 back to 0 degrees is the outer side.
    east = road(1, [(0, 0), (60, 0)], [2, 3])
    skew = road(2, [(0, 0), (40, 40)], [2, 4])
    back = road(3, [(-40, 40), (0, 0)], [5, 2])
    carriageway = build_layers([east, skew, back], AREA).carriageway
    assert carriageway.geom_type == "Polygon"
    assert len(carriageway.interiors) == 0
    # Only the mitre corner covers this point (ratio 1 / cos(22.5 deg) = 1.08).
    assert carriageway.contains(Point(-1.0, -2.6))
    mitre = Point(-2.7 * math.tan(math.radians(22.5)), -2.7)
    vertices = shapely.points(shapely.get_coordinates(carriageway.exterior))
    assert shapely.distance(vertices, mitre).min() < 0.006


def test_a_bend_inside_one_way_uses_the_same_mitre_limit():
    bend = road(1, [(-40, 0), (0, 0), (-40, 10)], [1, 2, 3])
    carriageway = build_layers([bend], AREA).carriageway
    # A turn of 166 deg: the unlimited mitre would reach 22 m beyond the node. The corner is
    # cut where the mitre reaches 2 half widths along the bisector.
    d1, d2 = np.array([-1.0, 0.0]), np.array([-40.0, 10.0]) / math.hypot(40, 10)
    bisector = -(d1 + d2) / np.linalg.norm(d1 + d2)
    reach = shapely.get_coordinates(carriageway.exterior) @ bisector
    assert reach.max() == pytest.approx(2.7 * MITRE_LIMIT, abs=0.01)


# Fixture 3: width change.


def test_width_change_keeps_each_width_up_to_the_shared_node():
    wide = road(1, [(-60, 0), (0, 0)], [1, 2], highway="primary", lanes="4")
    narrow = road(2, [(0, 0), (60, 0)], [2, 3], width="narrow")
    carriageway = build_layers([wide, narrow], AREA).carriageway
    assert section(carriageway, [(-1, -20), (-1, 20)]) == 13.0
    assert section(carriageway, [(1, -20), (1, 20)]) == 5.4
    assert carriageway.geom_type == "Polygon"


# Fixture 4: mapped crossing.


def crossing(**tags):
    main = road(1, [(-60, 0), (0, 0), (60, 0)], [1, 2, 3], sidewalk="both")
    walk = road(
        2,
        [(0, -8), (0, 0), (0, 8)],
        [5, 2, 6],
        highway="footway",
        footway="crossing",
        **tags,
    )
    return build_layers([main, walk], AREA)


def test_a_zebra_crossing_gets_bars_on_the_carriageway_only():
    layers = crossing(**{"crossing:markings": "zebra"})
    paint = layers.paint
    assert not paint.is_empty
    assert paint.difference(layers.carriageway).area == 0
    bars = shapely.get_parts(paint)
    assert len(bars) == 5
    assert bars[0].bounds[2] - bars[0].bounds[0] == pytest.approx(roads.CROSSING_LENGTH)
    assert layers.crossings == 1
    assert layers.marked == 1


@pytest.mark.parametrize(
    ("tags", "parts"),
    [
        ({"crossing:markings": "lines"}, 2),
        ({"crossing:markings": "dashes"}, 10),
        ({"crossing": "marked"}, 5),
        ({"crossing_ref": "zebra"}, 5),
        ({"crossing:markings": "ladder"}, 5),
    ],
)
def test_crossing_markings_follow_the_tags(tags, parts):
    assert len(shapely.get_parts(crossing(**tags).paint)) == parts


@pytest.mark.parametrize(
    "tags",
    [{"crossing:markings": "no"}, {"crossing": "unmarked"}, {}, {"crossing:markings": "surface"}],
)
def test_an_unmarked_crossing_gets_no_paint(tags):
    layers = crossing(**tags)
    assert layers.paint.is_empty
    assert layers.marked == 0


def test_a_lowered_kerb_is_only_where_the_crossing_is_tagged():
    lowered = crossing(kerb="lowered").kerbs
    raised = crossing().kerbs
    flush = crossing(kerb="flush").kerbs
    tagged = crossing(**{"kerb:height": "0.05"}).kerbs
    level = crossing(**{"kerb:height": "0", "kerb": "raised"}).kerbs
    invalid = crossing(**{"kerb:height": "high", "kerb": "lowered"}).kerbs
    negative = crossing(**{"kerb:height": "-0.05", "kerb": "lowered"}).kerbs
    edge = (np.array([0.0, 30.0]), np.array([2.7, 2.7]))
    assert lowered.lift(*edge).tolist() == pytest.approx([ROAD_LIFT + 0.03, ROAD_LIFT + 0.12])
    assert flush.lift(*edge).tolist() == pytest.approx([ROAD_LIFT, ROAD_LIFT + 0.12])
    assert tagged.lift(*edge).tolist() == pytest.approx([ROAD_LIFT + 0.05, ROAD_LIFT + 0.12])
    # A tagged height of 0 is a flush kerb and wins over the kerb type.
    assert level.lift(*edge).tolist() == pytest.approx([ROAD_LIFT, ROAD_LIFT + 0.12])
    # A height that is not a number falls back to the kerb type.
    assert invalid.lift(*edge).tolist() == lowered.lift(*edge).tolist()
    assert negative.lift(*edge).tolist() == lowered.lift(*edge).tolist()
    assert raised.lift(*edge).tolist() == pytest.approx([ROAD_LIFT + 0.12] * 2)
    # Half a ramp away from the crossing the kerb is half way up.
    ramp = lowered.lift(np.array([0.9 + 0.5]), np.array([2.7]))
    assert ramp.tolist() == pytest.approx([ROAD_LIFT + 0.03 + 0.09 / 2])


def test_the_crossing_approach_is_pedestrian_surface():
    layers = crossing(surface="asphalt")
    # The approach beyond the strips (|z| > 4.5) is walkable asphalt.
    assert layers.walk_asphalt.contains(Point(0, 6))
    assert not layers.paving.contains(Point(0, 6))
    assert layers.carriageway.contains(Point(0, 0))


# Fixture 5: detached sidewalk.


def test_a_detached_sidewalk_stays_where_it_is_and_no_strip_is_added():
    main = road(1, [(-60, 0), (60, 0)], [1, 2], **{"sidewalk:both": "separate"})
    walk = road(3, [(-60, -6), (60, -6)], [7, 8], highway="footway", footway="sidewalk")
    layers = build_layers([main, walk], AREA)
    assert layers.paving.area == pytest.approx(120 * 1.8)
    assert layers.paving.bounds == pytest.approx((-60, -6.9, 60, -5.1))
    assert layers.walk_asphalt.is_empty
    # The 2.4 m gap to the road is a grass verge behind a kerb stone (SNAP_GAP, VERGE_MAX).
    assert layers.verge.area == pytest.approx(120 * (2.4 - roads.KERB_WIDTH))
    assert layers.kerb.area == pytest.approx(120 * roads.KERB_WIDTH)


def test_sidewalk_sides_follow_the_way_direction():
    # The way runs east. Its left side is north, which is -z in the local frame.
    east = road(1, [(-60, 0), (60, 0)], [1, 2], **{"sidewalk:left": "yes"})
    layers = build_layers([east], AREA)
    assert layers.paving.bounds[3] < 0
    west = road(1, [(60, 0), (-60, 0)], [1, 2], sidewalk="left")
    assert build_layers([west], AREA).paving.bounds[1] > 0


def test_sidewalk_width_and_surface_tags_are_used():
    tags = {"sidewalk": "right", "sidewalk:right:width": "2.4", "sidewalk:right:surface": "asphalt"}
    layers = build_layers([road(1, [(-60, 0), (60, 0)], [1, 2], **tags)], AREA)
    assert section(layers.walk_asphalt, [(0, -20), (0, 20)]) == pytest.approx(2.4 - 0.15)
    assert layers.paving.is_empty
    both = {"sidewalk:both": "yes", "sidewalk:both:width": "1.2", "highway": "tertiary"}
    layers = build_layers([road(1, [(-60, 0), (60, 0)], [1, 2], **both)], AREA)
    assert section(layers.paving, [(0, -20), (0, 20)]) == pytest.approx(2 * (1.2 - 0.15))


def test_two_sidewalks_meeting_at_a_node_get_the_corner_fill():
    west = road(1, [(-30, 0), (0, 0)], [1, 2], highway="footway", footway="sidewalk")
    south = road(2, [(0, 0), (0, 30)], [2, 3], highway="footway", footway="sidewalk")
    paving = build_layers([west, south], AREA).paving
    # Only the mitre corner of the two 1.8 m footways covers this point.
    assert paving.contains(Point(0.8, -0.8))
    assert paving.geom_type == "Polygon"


def test_a_driveway_does_not_cut_the_sidewalk():
    # One driveway ends on the road without a shared node, the other shares node 9.
    main = road(1, [(-60, 0), (10, 0), (60, 0)], [1, 9, 2], sidewalk="both")
    drive = road(2, [(0, 0), (0, 20)], [3, 4], highway="service", service="driveway")
    joined = road(5, [(10, 0), (10, -20)], [9, 10], highway="service", service="driveway")
    layers = build_layers([main, drive, joined], AREA)
    assert layers.paving.contains(Point(0, 3.6))
    assert layers.driveway.contains(Point(0, 10))
    assert layers.paving.contains(Point(10, -3.6))
    assert layers.driveway.contains(Point(10, -10))
    assert layers.driveway.intersection(layers.carriageway).area == 0


def test_pedestrian_and_car_areas_use_the_mapped_footprint():
    square = [(10, 10), (20, 10), (20, 20), (10, 20), (10, 10)]
    plaza = road(1, square, [1, 2, 3, 4, 1], highway="pedestrian", area="yes")
    yard = road(2, [(x + 20, z) for x, z in square], [5, 6, 7, 8, 5], area="yes")
    track = road(
        3, [(x, z + 20) for x, z in square], [9, 10, 11, 12, 9], highway="track", area="yes"
    )
    steps = road(
        4, [(x, z + 40) for x, z in square], [13, 14, 15, 16, 13], highway="steps", area="yes"
    )
    layers = build_layers([plaza, yard, track, steps], AREA)
    assert layers.paving.area == pytest.approx(100)
    assert layers.carriageway.area == pytest.approx(200)
    meshes, _ = mesh_layers(layers)
    asphalt = [m for m in meshes if m.material == "asphalt"]
    assert {int(half) for m in asphalt for _, half in m.across} == {1}


# Width rule 1: a mapped carriageway polygon (area:highway) that fits.

LOPSIDED = box(-20, -2, 20, 4.5)


def test_a_fitting_polygon_beats_the_width_tag_on_its_stretch_only():
    main = road(1, [(-60, 0), (60, 0)], [1, 2], width="6")
    carriageway = build_layers([main], AREA, [LOPSIDED]).carriageway
    assert section(carriageway, [(0, -20), (0, 20)]) == 6.5
    assert section(carriageway, [(-40, -20), (-40, 20)]) == 6.0
    # No gap and no overlap where the polygon meets the buffered road.
    assert carriageway.geom_type == "Polygon"
    assert carriageway.area == pytest.approx(80 * 6 + 40 * 6.5)


def test_a_polygon_that_does_not_fit_is_ignored():
    # The square reaches 7 m from the centreline, more than one full width (5.4 m).
    main = road(1, [(-60, 0), (60, 0)], [1, 2])
    carriageway = build_layers([main], AREA, [box(-3, -7, 3, 7)]).carriageway
    assert section(carriageway, [(0, -20), (0, 20)]) == 5.4
    assert carriageway.area == pytest.approx(120 * 5.4)


@pytest.mark.parametrize(("gap", "filled"), [(1.5, True), (2.5, False)])
def test_a_polygon_near_the_junction_sets_the_arm_width_there(gap, filled):
    # An L-bend of two ways; the polygon on the west arm ends `gap` metres before the node.
    west = road(1, [(-60, 0), (0, 0)], [1, 2])
    south = road(2, [(0, 0), (0, 60)], [2, 3])
    polygon = box(-20, -4.5, -gap, 2)
    carriageway = build_layers([west, south], AREA, [polygon]).carriageway
    # The outer corner fill uses the polygon edge (4.5 m) only within 2 m of the node.
    assert carriageway.contains(Point(1, -3.5)) is filled
    assert carriageway.contains(Point(1, -2))


def test_sidewalk_strips_start_at_the_polygon_edge():
    main = road(1, [(-60, 0), (60, 0)], [1, 2], sidewalk="both")
    layers = build_layers([main], AREA, [LOPSIDED])
    assert section(layers.raised, [(0, 0), (0, 20)]) == pytest.approx(1.8)
    assert section(layers.raised, [(-40, 0), (-40, 20)]) == pytest.approx(1.8)
    # Each side starts at its own mapped edge: 4.5 m on one side and 2 m on the other.
    assert section(layers.raised, [(0, 0), (0, -20)]) == pytest.approx(1.8)
    assert layers.raised.contains(Point(0, -3.7))
    assert not layers.raised.contains(Point(0, -3.9))
    assert layers.raised.area == pytest.approx(2 * 80 * 1.8 + 2 * 40 * 1.8)
    assert layers.raised.intersection(layers.carriageway).area == 0


def test_carriageway_areas_reads_closed_mapped_carriageways_in_the_area():
    ring = [(-20, -2), (20, -2), (20, 4.5), (-20, 4.5), (-20, -2)]
    elements = [
        osm_way(ring, **{"area:highway": "residential"}) | {"id": 1, "nodes": [1, 2, 3, 4, 1]},
        osm_way(ring, **{"area:highway": "traffic_island"}) | {"id": 2, "nodes": [1, 2, 3, 4, 1]},
        osm_way(ring[:3], **{"area:highway": "residential"}) | {"id": 3, "nodes": [1, 2, 3]},
        osm_way([(x + 3000, z) for x, z in ring], **{"area:highway": "primary"})
        | {"id": 4, "nodes": [5, 6, 7, 8, 5]},
        {"type": "node", "id": 99, "lat": 48.1, "lon": 11.7},
    ]
    found = roads.carriageway_areas(elements, AREA)
    assert len(found) == 1
    assert found[0].area == pytest.approx(40 * 6.5, abs=0.5)


def test_a_mapped_pedestrian_area_is_walking_surface_and_not_carriageway():
    # The plaza fits the street (4 m from the centreline at most) and reaches beyond its edge.
    ring = [(-20, -3.5), (20, -3.5), (20, 4), (-20, 4), (-20, -3.5)]
    elements = [
        osm_way(ring, **{"area:highway": "pedestrian"}) | {"id": 1, "nodes": [1, 2, 3, 4, 1]},
        osm_way(ring, **{"area:highway": "footway"}) | {"id": 2, "nodes": [1, 2, 3, 4, 1]},
        osm_way(ring, **{"area:highway": "residential"}) | {"id": 3, "nodes": [1, 2, 3, 4, 1]},
    ]
    assert len(roads.carriageway_areas(elements, AREA)) == 1
    assert len(roads.walking_areas(elements, AREA)) == 2
    main = road(1, [(-60, 0), (60, 0)], [1, 2])
    plaza = [shapely.Polygon(ring)]
    layers = build_layers([main], AREA, (), walk_areas=plaza)
    # The street keeps its default width; the rest of the plaza is pedestrian paving.
    assert section(layers.carriageway, [(0, -20), (0, 20)]) == 5.4
    assert layers.paving.contains(Point(0, 3.6))
    assert not layers.paving.contains(Point(0, -3.6))
    meshes, _ = mesh_layers(layers)
    query = SurfaceHeight(meshes, flat(1000, size=81, x_min=-80, z_min=-80))
    assert query.height(0, 3.6) == pytest.approx(10 + ROAD_LIFT + KERB_HEIGHT)
    assert query.height(0, 0) == pytest.approx(10 + ROAD_LIFT)


# Fixture 6: tile seam, and the encoded mesh.

X_SEAM = -1100 + 2 * TILE


def seam_layers():
    main = road(1, [(X_SEAM - 30, 0.3), (X_SEAM + 30, 0.3)], [1, 2], sidewalk="both")
    return build_layers([main], Point(X_SEAM, 0).buffer(500))


def test_tile_seam_shares_vertices_without_gap_or_overlap():
    meshes, edges = mesh_layers(seam_layers())
    assert {mesh.tile for mesh in meshes} == {(X_SEAM - TILE, -100), (X_SEAM, -100)}
    for material in ("asphalt", "paving", "concrete"):
        sides = []
        for mesh in meshes:
            if mesh.material == material:
                xz = mesh.xz()
                sides.append({tuple(p) for p in np.round(xz[np.isclose(xz[:, 0], X_SEAM)], 4)})
        assert len(sides) == 2
        assert sides[0] == sides[1] != set()
    area = sum(mesh.area() for mesh in meshes if mesh.material == "asphalt")
    assert area == pytest.approx(60 * 5.4)
    assert len(edges) == 2


def test_slanted_kerb_ramp_shares_positions_and_heights_at_the_tile_seam():
    empty = shapely.Polygon()
    kerb = shapely.Polygon([(-102, -0.12), (-102, 0.12), (-98, -0.38), (-98, -0.62)])
    lowered = shapely.Polygon([(-101, -0.4), (-99, -0.25), (-99, 0.05), (-101, -0.1)])
    layers = roads.Layers(empty, empty, empty, empty, kerb, empty, roads.Kerbs(((lowered, 0.03),)))
    (west, east), _ = mesh_layers(layers)
    assert (west.tile, east.tile) == ((-300, -100), (-100, -100))
    for mesh in (west, east):
        on_seam = mesh.xz()[:, 0] == -100
        assert set(zip(mesh.positions[on_seam, 1], mesh.lifts[on_seam], strict=True)) == {
            (9963, 64),
            (9968, 60),
            (9987, 60),
        }


def test_a_kerb_along_a_tile_boundary_belongs_to_one_tile():
    # The carriageway edge of this road lies exactly on the tile boundary z = -100.
    main = road(1, [(-60, -102.7), (60, -102.7)], [1, 2], sidewalk="both")
    _, edges = mesh_layers(build_layers([main], AREA))
    segments = [
        tuple(sorted(map(tuple, np.round(np.asarray(edge.tile) + pair / 100, 2).tolist())))
        for edge in edges
        for points, _, _ in edge.runs
        for pair in np.stack((points[:-1], points[1:]), axis=1)
    ]
    on_boundary = [segment for segment in segments if {z for _, z in segment} == {-100}]
    assert sum(math.dist(*segment) for segment in on_boundary) == pytest.approx(120)
    assert len(segments) == len(set(segments))


def test_surfaces_face_up_and_carry_the_lift():
    meshes, _ = mesh_layers(seam_layers())
    for mesh in meshes:
        xz = mesh.xz()
        assert (roads.signed_area(*(xz[mesh.indices[:, k]] for k in range(3))) < 0).all()
        expected = {"asphalt": 30, "paving": 150, "concrete": 150}[mesh.material]
        assert set(mesh.lifts.tolist()) == {expected}
    assert ROAD_LIFT == 0.03
    assert KERB_HEIGHT == 0.12


def test_edges_close_the_raised_strips_with_kerbs_and_skirts():
    _, edges = mesh_layers(seam_layers())
    runs = [run for edge in edges for run in edge.runs]
    kerbs = [points for points, _, kerb in runs if kerb]
    skirts = [points for points, _, kerb in runs if not kerb]
    to_world = {
        id(points): np.asarray(edge.tile) + points / 100
        for edge in edges
        for points, _, _ in edge.runs
    }
    kerb_z = {round(abs(z - 0.3), 2) for points in kerbs for z in to_world[id(points)][:, 1]}
    assert kerb_z == {2.7}
    assert {round(abs(z - 0.3), 2) for points in skirts for z in to_world[id(points)][:, 1]} >= {
        4.5
    }
    assert {top for _, tops, _ in runs for top in tops.tolist()} == {150}
    for points, _, _ in runs:
        world = to_world[id(points)]
        (px, pz), (qx, qz) = world[0], world[1]
        length = math.hypot(qx - px, qz - pz)
        # 2 cm to the right of the first segment is on the raised strip.
        right_x = (px + qx) / 2 + 0.02 * (qz - pz) / length
        right_z = (pz + qz) / 2 - 0.02 * (qx - px) / length
        assert 2.7 < abs(right_z - 0.3) < 4.5
        assert abs(right_x - X_SEAM) < 30


def test_paint_lies_above_the_asphalt():
    meshes, _ = mesh_layers(crossing(**{"crossing:markings": "zebra"}))
    (paint,) = [mesh for mesh in meshes if mesh.material == "paint"]
    assert set(paint.lifts.tolist()) == {round((ROAD_LIFT + PAINT_LIFT) * 1000)}


def test_lowered_kerbs_get_vertices_where_the_ramp_starts_and_ends():
    layers = crossing(kerb="lowered")
    meshes, edges = mesh_layers(layers)
    query = SurfaceHeight(meshes, flat(500, size=81, x_min=-80, z_min=-80))
    assert query.height(0.0, 3.5) == pytest.approx(5 + ROAD_LIFT + 0.03, abs=0.0006)
    assert query.height(1.4, 3.5) == pytest.approx(5 + ROAD_LIFT + 0.075, abs=0.002)
    assert query.height(3.0, 3.5) == pytest.approx(5 + ROAD_LIFT + KERB_HEIGHT, abs=0.0006)
    tops = {top for edge in edges for _, run_tops, kerb in edge.runs if kerb for top in run_tops}
    assert {60, 150} <= tops


def test_encode_and_decode_round_trip_and_the_height_query():
    meshes, edges = mesh_layers(seam_layers())
    data = encode(meshes, edges, {"note": "ü"})
    header, decoded, decoded_edges = decode(data)
    assert data[:4] == b"RDS1"
    assert header["format"] == 3
    assert header["stats"] == {"note": "ü"}
    assert header["edgeBottoms"] == [ROAD_LIFT, -roads.SKIRT_DEPTH]
    for before, after in zip(meshes, decoded, strict=True):
        assert before.tile == after.tile
        assert before.material == after.material
        assert np.array_equal(before.positions, after.positions)
        assert np.array_equal(before.lifts, after.lifts)
        assert np.array_equal(before.indices, after.indices)
        assert (before.across is None) == (after.across is None)
        if before.across is not None:
            assert np.array_equal(before.across, after.across)
    assert any(mesh.across is not None for mesh in decoded)
    for before, after in zip(edges, decoded_edges, strict=True):
        assert before.tile == after.tile
        for (p, t, k), (q, u, m) in zip(before.runs, after.runs, strict=True):
            assert np.array_equal(p, q)
            assert np.array_equal(t, u)
            assert k == m
    # A ground that rises 1 cm per metre towards the east.
    columns = np.arange(41) * 2
    grid = np.tile(1000 + columns, (41, 1)).astype("<u2")
    ground = Ground(grid, X_SEAM - 40, -40.0, 2.0)
    query = SurfaceHeight(decoded, ground)
    assert query.height(X_SEAM - 10, 0.3) == pytest.approx(10.30 + ROAD_LIFT, abs=1e-9)
    assert query.height(X_SEAM + 5, 3.9) == pytest.approx(10.45 + 0.15, abs=1e-9)
    assert query.height(X_SEAM, 30) is None


def test_decode_rejects_other_files():
    with pytest.raises(ValueError, match="Not a roads file"):
        decode(b"glTF" + bytes(8))


def test_decode_rejects_the_older_format_without_differences():
    data = encode([], [], {}).replace(b'"format":3', b'"format":2')
    with pytest.raises(ValueError, match="roads format 2, expected 3"):
        decode(data)


def test_the_file_stores_differences():
    """REQ-073: neighbours differ little, so the high bytes are 0 and gzip packs them well."""
    mesh = Mesh(
        (0, 0),
        "asphalt",
        np.array([[1000, 2000], [1001, 2000], [1000, 2002]], "<u2"),
        np.array([30, 30, -30], "<i2"),
        np.array([[0, 1, 2]]),
    )
    data = encode([mesh], [], {})
    (length,) = struct.unpack_from("<I", data, 4)
    # Steps of x: 1000, 1, -1, of z: 2000, 0, 2, of the height: 30, 0, -60, of the indices: 0, 1, 1.
    x = [2000 & 255, 2, 1, 2000 >> 8, 0, 0]
    z = [4000 & 255, 0, 4, 4000 >> 8, 0, 0]
    y = [60, 0, 119, 0, 0, 0]
    corners = [0, 2, 2, 0, 0, 0]
    assert list(data[8 + length :]) == [*x, *z, *y, 0, 0, *corners, 0, 0]


def test_large_meshes_use_32_bit_indices():
    count = 70000
    positions = np.column_stack((np.arange(count) % 20000, np.arange(count) // 20000))
    mesh = Mesh(
        (0, 0),
        "asphalt",
        positions.astype("<u2"),
        np.zeros(count, "<i2"),
        np.array([[0, 1, count - 1]]),
    )
    header, (decoded,), _ = decode(encode([mesh], [], {}))
    assert header["meshes"][0]["indexBytes"] == 4
    assert decoded.indices.tolist() == [[0, 1, count - 1]]


def test_tiles_without_a_piece_are_skipped():
    a = road(1, [(-150, -150), (-120, -150)], [1, 2])
    b = road(2, [(120, 120), (150, 120)], [3, 4])
    meshes, edges = mesh_layers(build_layers([a, b], AREA))
    assert [mesh.tile for mesh in meshes] == [(-300, -300), (100, 100)]
    assert edges == []


def test_edge_runs_keep_the_raised_side_on_the_right_and_drop_collapsed_runs():
    raised, kerb_road = box(0, 0, 10, 2), box(0, -5, 10, 0)
    lines = shapely.MultiLineString([[(0, 0), (10, 0)], [(20, 0), (20.003, 0)]])
    edges = roads.edge_runs(lines, (-100, -100), raised, kerb_road, roads.Kerbs())
    ((points, tops, kerb),) = edges.runs
    assert points.tolist() == [[11000, 10000], [10000, 10000]]
    assert tops.tolist() == [150, 150]
    assert kerb


def test_nothing_to_mesh_gives_no_meshes():
    layers = build_layers([road(1, [(-10, 0), (10, 0)], [1, 2])], Point(500, 500).buffer(5))
    assert mesh_layers(layers) == ([], [])


# Shared fixture: tests/unit/roads read the same file through the TypeScript loader.

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "roads_t_junction.bin"


def fixture_bytes():
    main = road(1, [(-40, 0), (0, 0), (40, 0)], [1, 2, 3], sidewalk="both", width="6")
    side = road(2, [(0, 0), (0, 40)], [2, 4], **{"sidewalk:right": "yes"})
    walk = road(3, [(25, -8), (25, 8)], [5, 6], highway="footway", footway="crossing")
    walk.tags.update({"crossing:markings": "zebra", "kerb": "lowered"})
    meshes, edges = mesh_layers(build_layers([main, side, walk], AREA))
    return encode(meshes, edges, {"fixture": "t-junction"})


def test_the_shared_fixture_matches_the_encoder():
    # After a deliberate format change, regenerate the file from the repository root with:
    # python -c "from tests.pipeline.test_roads import *; FIXTURE.write_bytes(fixture_bytes())"
    assert FIXTURE.read_bytes() == fixture_bytes()


# OSM input.


def test_read_ways_keeps_highways_at_ground_level_inside_the_area():
    elements = [
        osm_way([(0, 0), (10, 0)], highway="residential") | {"id": 1, "nodes": [1, 2]},
        osm_way([(0, 5), (10, 5)], highway="residential", tunnel="yes")
        | {"id": 2, "nodes": [3, 4]},
        osm_way([(0, 9), (10, 9)], highway="primary", bridge="yes") | {"id": 3, "nodes": [5, 6]},
        osm_way([(0, 9), (10, 9)], highway="service", tunnel="building_passage")
        | {"id": 4, "nodes": [7, 8]},
        osm_way([(0, 9), (10, 9)], building="yes") | {"id": 5, "nodes": [9, 10]},
        osm_way([(3000, 0), (3010, 0)], highway="residential") | {"id": 6, "nodes": [11, 12]},
        {"type": "node", "id": 99, "lat": 48.1, "lon": 11.7},
    ]
    ways = read_ways(elements, AREA)
    # The street on the bridge is drawn: the ground below it is lifted (REQ-067).
    assert [way.id for way in ways] == [1, 3, 4]
    assert ways[0].nodes == (1, 2)
    assert ways[0].line.coords[0] == pytest.approx((0, 0), abs=0.01)
    # North is -z in the local frame.
    north = read_ways(
        [osm_way([(0, 0), (0, 10)], highway="footway") | {"id": 7, "nodes": [1, 2]}], AREA
    )
    assert north[0].line.coords[1] == pytest.approx((0, -10), abs=0.01)


def test_build_roads_from_osm_json(tmp_path):
    elements = [
        osm_way([(-60, 0), (0, 0), (60, 0)], highway="residential", sidewalk="both")
        | {"id": 1, "nodes": [1, 2, 3]},
        osm_way([(0, 0), (0, 40)], highway="residential") | {"id": 2, "nodes": [2, 4]},
        osm_way([(30, 8), (30, -8)], highway="footway", footway="crossing")
        | {"id": 3, "nodes": [5, 6]},
    ]
    path = tmp_path / "osm.json"
    path.write_text(json.dumps({"elements": elements}), encoding="utf-8")
    data, stats = roads.build_roads(path)
    header, meshes, edges = decode(data)
    assert header["stats"] == stats
    assert stats["carriagewayKm"] == pytest.approx(0.16, abs=0.001)
    assert stats["crossings"] == 1
    assert stats["markedCrossings"] == 0
    assert (stats["loweredKerbs"], stats["loweredDriveways"], stats["vergeM2"]) == (0, 0, 0)
    assert stats["sidewalkM2"] > 0
    assert stats["kerbKm"] > 0
    assert {mesh.material for mesh in meshes} == {"asphalt", "paving", "concrete"}
    assert stats["vertices"] == sum(len(mesh.positions) for mesh in meshes)
    # A mapped carriageway on the side road widens it (width rule 1).
    ring = [(-4, 10), (4, 10), (4, 30), (-4, 30), (-4, 10)]
    polygon = osm_way(ring, **{"area:highway": "residential"}) | {"nodes": [7, 8, 9, 10, 7]}
    path.write_text(json.dumps({"elements": [*elements, polygon]}), encoding="utf-8")
    assert roads.build_roads(path)[1]["carriagewayM2"] == pytest.approx(
        stats["carriagewayM2"] + 20 * (8 - 5.4), abs=0.5
    )
    assert stats["triangles"] == sum(len(mesh.indices) for mesh in meshes)
    assert stats["edgePoints"] == sum(len(p) for edge in edges for p, _, _ in edge.runs)


def test_published_roads_pave_sidewalks_and_draw_mapped_markings(tmp_path):
    elements = [
        osm_way(
            [(-60, 0), (60, 0)],
            highway="residential",
            **{"sidewalk:right": "yes", "sidewalk:right:surface": "asphalt"},
        )
        | {"id": 1, "nodes": [1, 2]},
        osm_way([(-60, 4), (60, 4)], highway="footway", footway="sidewalk", surface="asphalt")
        | {"id": 2, "nodes": [3, 4]},
        osm_way(
            [(30, 8), (30, -8)],
            highway="footway",
            footway="crossing",
            kerb="lowered",
            **{"crossing:markings": "zebra"},
        )
        | {"id": 3, "nodes": [5, 6]},
    ]
    path = tmp_path / "osm.json"
    path.write_text(json.dumps({"elements": elements}), encoding="utf-8")
    data, stats = roads.build_roads(path)
    _, meshes, _ = decode(data)
    assert (stats["crossings"], stats["markedCrossings"], stats["loweredKerbs"]) == (1, 1, 1)
    asphalt = [m for m in meshes if m.material == "asphalt"]
    half_widths = {int(half) for m in asphalt for _, half in m.across}
    materials = {m.material for m in meshes}
    assert (half_widths, materials) == ({270}, {"asphalt", "paving", "concrete", "paint"})
    paving = [m for m in meshes if m.material == "paving"]
    surface = SurfaceHeight(paving, flat())
    for z in (-3.6, 3.6):
        assert surface.height(0, z) == pytest.approx(10.15)


# Review fixes: kerb zones, driveway kerbs and gaps to separate sidewalks.


@pytest.mark.parametrize("tags", [{"kerb": "raised"}, {"kerb:height": "0.12"}])
def test_a_kerb_at_default_height_makes_no_zone(tags):
    assert crossing(**tags).kerbs.zones == ()


def test_a_tagged_kerb_can_be_higher_than_the_default():
    meshes, _ = mesh_layers(crossing(**{"kerb:height": "0.2"}))
    surface = SurfaceHeight(meshes, flat())
    assert surface.height(0, 0) == pytest.approx(10.03)
    assert surface.height(0, 3.6) == pytest.approx(10.23)
    assert surface.height(10, 3.6) == pytest.approx(10.15)


def many_lowered_crossings(count):
    main = road(1, [(-200, 0), (200, 0)], [1, 2], sidewalk="both")
    walks = [
        road(10 + k, [(x, -8), (x, 8)], [100 + 2 * k, 101 + 2 * k], **LOWERED)
        for k, x in enumerate(np.linspace(-190, 190, count))
    ]
    return build_layers([main, *walks], AREA)


LOWERED = {"highway": "footway", "footway": "crossing", "kerb": "lowered"}


def test_many_kerb_zones_cut_a_surface_into_at_most_three_pieces():
    layers = many_lowered_crossings(20)
    assert len(layers.kerbs.zones) == 20
    pieces = roads.ramp_cuts(layers.paving, layers.kerbs)
    assert 1 <= len(pieces) <= 3
    assert sum(piece.area for piece in pieces) == pytest.approx(layers.paving.area)
    lines = roads.ramp_cuts(layers.raised.boundary, layers.kerbs)
    assert 1 <= len(lines) <= 3
    (empty,) = roads.ramp_cuts(shapely.Polygon(), layers.kerbs)
    assert empty.is_empty


def test_kerb_lift_uses_the_nearest_zone_among_many():
    kerbs = many_lowered_crossings(20).kerbs
    xs = np.array([-190.0, -190.0 + 0.9 + 0.5, 0.0, 190.0, 60.0])
    zs = np.full(5, 2.7)
    near = ROAD_LIFT + 0.03
    assert kerbs.lift(xs, zs).tolist() == pytest.approx(
        [near, near + 0.09 / 2, ROAD_LIFT + KERB_HEIGHT, near, ROAD_LIFT + KERB_HEIGHT]
    )


def test_twenty_lowered_crossings_mesh_with_few_pieces():
    meshes, edges = mesh_layers(many_lowered_crossings(20))
    tops = {top for edge in edges for _, run_tops, kerb in edge.runs if kerb for top in run_tops}
    assert {60, 150} <= tops
    assert sum(len(mesh.indices) for mesh in meshes) < 3000


def driveway_layers():
    main = road(1, [(-60, 0), (60, 0)], [1, 2], sidewalk="both")
    drive = road(2, [(0, 0), (0, 20)], [3, 4], highway="service", service="driveway")
    return build_layers([main, drive], AREA)


def test_a_driveway_lowers_the_kerb_where_it_meets_the_sidewalk():
    layers = driveway_layers()
    lift = layers.kerbs.lift
    # The road-side kerb and the back of the sidewalk are lowered across the driveway.
    assert lift(np.array([0.0, 0.0]), np.array([2.75, 4.45])).tolist() == pytest.approx(
        [ROAD_LIFT + roads.DRIVEWAY_KERB] * 2
    )
    # The other side of the road and the kerb away from the driveway keep the full height.
    assert lift(np.array([0.0, 10.0]), np.array([-2.75, 2.75])).tolist() == pytest.approx(
        [ROAD_LIFT + KERB_HEIGHT] * 2
    )
    assert layers.driveways == 1
    assert len(layers.kerbs.zones) == 1
    assert roads.DRIVEWAY_KERB == 0.03


def separate(gap, width=1.8, length=120):
    """A road with a separate sidewalk on its north side, gap metres from the carriageway."""
    main = road(1, [(-60, 0), (60, 0)], [1, 2], **{"sidewalk:left": "separate"})
    z = -(2.7 + gap + width / 2)
    walk = road(
        3, [(-length / 2, z), (length / 2, z)], [7, 8], highway="footway", footway="sidewalk"
    )
    return build_layers([main, walk], AREA)


def walkway(layers):
    return layers.paving.union(layers.walk_asphalt).union(layers.kerb)


@pytest.mark.parametrize("gap", [0.05, 0.3, 1.0])
def test_a_sidewalk_up_to_one_metre_from_the_road_reaches_the_kerb(gap):
    layers = separate(gap)
    pedestrian = walkway(layers)
    # The sidewalk keeps its outer edge and now meets the carriageway edge.
    assert pedestrian.bounds[1] == pytest.approx(-(2.7 + gap + 1.8), abs=0.01)
    assert section(pedestrian, [(0, -20), (0, 0)]) == pytest.approx(gap + 1.8, abs=0.01)
    assert section(layers.kerb, [(0, -20), (0, 0)]) == pytest.approx(roads.KERB_WIDTH, abs=0.01)
    assert layers.verge.is_empty
    # Kerb faces, not skirts, along the road edge.
    _, edges = mesh_layers(layers)
    kerb_length = sum(
        np.linalg.norm(np.diff(np.asarray(e.tile) + p / 100, axis=0), axis=1).sum()
        for e in edges
        for p, _, kerb in e.runs
        if kerb
    )
    assert kerb_length == pytest.approx(120, abs=0.5)


@pytest.mark.parametrize("gap", [1.01, 1.2, 2.0, 3.0, 3.5, 5.75])
def test_a_wider_gap_becomes_a_grass_verge_with_a_kerb_on_the_road_side(gap):
    layers = separate(gap)
    # The verge fills the gap behind the kerb stone; the sidewalk stays where it is.
    assert section(layers.verge, [(0, -20), (0, 0)]) == pytest.approx(
        gap - roads.KERB_WIDTH, abs=0.01
    )
    assert section(layers.paving, [(0, -20), (0, 0)]) == pytest.approx(1.8, abs=0.01)
    assert section(layers.kerb, [(0, -20), (0, 0)]) == pytest.approx(roads.KERB_WIDTH, abs=0.01)
    assert layers.raised.contains(Point(0, -2.8 - gap / 2))


def test_a_sidewalk_beyond_the_verge_limit_stays_detached():
    layers = separate(6.5)
    assert layers.verge.is_empty
    assert layers.kerb.is_empty
    assert walkway(layers).bounds == pytest.approx((-60, -11.0, 60, -9.2), abs=0.01)


def test_a_detached_pedestrian_plaza_does_not_make_a_road_verge():
    main = road(1, [(-60, 0), (60, 0)], [1, 2])
    plaza = road(
        2,
        [(-20, -8), (20, -8), (20, -5), (-20, -5), (-20, -8)],
        [3, 4, 5, 6, 3],
        highway="pedestrian",
        area="yes",
    )
    layers = build_layers([main, plaza], AREA)
    assert layers.verge.is_empty
    assert layers.paving.area == 120


@pytest.mark.parametrize("gap", [0.3, 5.3])
def test_a_sidewalk_endpoint_facing_another_road_stays_detached(gap):
    main = road(1, [(-60, 0), (60, 0)], [1, 2])
    walk = road(2, [(0, -2.7 - gap), (0, -30)], [3, 4], highway="footway", footway="sidewalk")
    layers = build_layers([main, walk], AREA)
    assert layers.verge.is_empty
    assert layers.kerb.is_empty
    assert layers.paving.bounds == pytest.approx((-0.9, -30, 0.9, -2.7 - gap), abs=0.01)


def test_a_verge_lets_a_driveway_through():
    main = road(1, [(-60, 0), (60, 0)], [1, 2], **{"sidewalk:left": "separate"})
    walk = road(3, [(-60, -5.1), (60, -5.1)], [7, 8], highway="footway", footway="sidewalk")
    drive = road(2, [(0, 0), (0, -20)], [3, 4], highway="service", service="driveway")
    layers = build_layers([main, walk, drive], AREA)
    assert layers.driveway.contains(Point(0, -3.3))
    assert not layers.verge.contains(Point(0, -3.3))
    assert layers.verge.contains(Point(10, -3.3))


def test_verge_meshes_are_grass_at_the_kerb_height():
    meshes, _ = mesh_layers(separate(2.0))
    (grass,) = [mesh for mesh in meshes if mesh.material == "grass"]
    assert set(grass.lifts.tolist()) == {round((ROAD_LIFT + KERB_HEIGHT) * 1000)}
    assert roads.MATERIALS == ("asphalt", "paving", "concrete", "paint", "grass")


def test_asphalt_vertices_carry_the_offset_from_the_centreline_and_the_half_width():
    meshes, _ = mesh_layers(seam_layers())
    asphalt = [mesh for mesh in meshes if mesh.material == "asphalt"]
    for mesh in asphalt:
        z = mesh.xz()[:, 1]
        # The way runs east at z = 0.3; across is positive on its right side (+z).
        assert mesh.across[:, 0].tolist() == np.rint((z - 0.3) * 100).tolist()
        assert set(mesh.across[:, 1].tolist()) == {270}
    others = [mesh for mesh in meshes if mesh.material != "asphalt"]
    assert all(mesh.across is None for mesh in others)


def test_walking_asphalt_has_no_half_width():
    tags = {"sidewalk": "right", "sidewalk:right:surface": "asphalt"}
    meshes, _ = mesh_layers(build_layers([road(1, [(-60, 0), (60, 0)], [1, 2], **tags)], AREA))
    (asphalt,) = [mesh for mesh in meshes if mesh.material == "asphalt"]
    walk = asphalt.xz()[:, 1] > 2.75
    assert walk.any()
    assert (~walk).any()
    assert set(asphalt.across[walk, 1].tolist()) == {0}
    assert set(asphalt.across[walk, 0].tolist()) == {0}
    assert set(asphalt.across[~walk, 1].tolist()) == {270}


def test_the_kerb_line_extension_takes_the_surface_of_the_sidewalk():
    main = road(1, [(-60, 0), (60, 0)], [1, 2], **{"sidewalk:left": "separate"})
    walk = road(3, [(-60, -3.9), (60, -3.9)], [7, 8], highway="footway", footway="sidewalk")
    walk.tags["surface"] = "asphalt"
    layers = build_layers([main, walk], AREA)
    assert section(layers.walk_asphalt, [(0, -20), (0, 0)]) == pytest.approx(2.1 - 0.15, abs=0.01)
    assert layers.paving.is_empty


def test_kerb_line_extension_preserves_an_adjacent_paving_section():
    main = road(1, [(-60, 0), (60, 0)], [1, 2], **{"sidewalk:left": "separate"})
    asphalt = road(
        2,
        [(-60, -4), (0, -4)],
        [3, 4],
        highway="footway",
        footway="sidewalk",
        surface="asphalt",
    )
    paved = road(
        3,
        [(0, -4), (60, -4)],
        [4, 5],
        highway="footway",
        footway="sidewalk",
        surface="paving_stones",
    )
    layers = build_layers([main, asphalt, paved], AREA)
    assert layers.walk_asphalt.contains(Point(-20, -2.95))
    assert layers.paving.contains(Point(20, -2.95))


def test_a_driveway_without_a_sidewalk_keeps_no_kerb_zone():
    main = road(1, [(-60, 0), (60, 0)], [1, 2])
    drive = road(2, [(0, 0), (0, 20)], [3, 4], highway="service", service="driveway")
    layers = build_layers([main, drive], AREA)
    assert layers.driveways == 0
    assert layers.kerbs.zones == ()


def test_quantization_does_not_fold_one_triangle_over_another():
    shape = shapely.Polygon([(0, 1), (0.026, 1.014), (0.04, 1.02), (0.25, 0.1)])
    vertices, _, indices = roads.surface([shape], (0, 0), lambda x, _: np.zeros_like(x))
    faces = shapely.polygons(vertices[indices])
    assert shapely.area(faces).sum() == shapely.union_all(faces).area == 204


def test_tracks_get_a_carriageway_and_linear_pedestrian_streets_get_paving():
    track = road(1, [(-15, 0), (15, 0)], [1, 2], highway="track")
    pedestrian = road(2, [(-15, 20), (15, 20)], [3, 4], highway="pedestrian")
    layers = build_layers([track, pedestrian], AREA)
    assert layers.carriageway.bounds == (-15, -1.5, 15, 1.5)
    assert layers.paving.bounds == (-15, 18, 15, 22)


# Separately mapped crossing nodes, kerb nodes and carriageway areas, as Overpass sends them.


def osm_node(ident, x, north, **tags):
    (lon,), (lat,) = transform("EPSG:25832", "EPSG:4326", [E + x], [N + north])
    return {"type": "node", "id": ident, "lat": lat, "lon": lon} | ({"tags": tags} if tags else {})


def detail_elements():
    zebra = {"highway": "crossing", "crossing:markings": "zebra"}
    return [
        osm_node(1, -60, 0),
        osm_node(2, -20, 0, **zebra, kerb="lowered"),
        osm_node(3, 20, 0, **zebra),
        osm_node(6, 20, -2.7, barrier="kerb", kerb="flush"),
        osm_node(7, 20, 2.7, barrier="kerb", kerb="flush"),
        osm_way([(-60, 0), (-20, 0), (20, 0), (60, 0)], highway="residential", sidewalk="both")
        | {"id": 1, "nodes": [1, 2, 3, 4]},
        # The crossing way carries no markings itself; its node on the road does.
        osm_way([(20, -8), (20, -2.7), (20, 0), (20, 2.7), (20, 8)], highway="footway")
        | {
            "id": 2,
            "nodes": [5, 6, 3, 7, 8],
            "tags": {"highway": "footway", "footway": "crossing"},
        },
        # A carriageway area without a highway tag (width rule 1).
        osm_way(
            [(30, -2), (50, -2), (50, 4.5), (30, 4.5), (30, -2)], **{"area:highway": "residential"}
        )
        | {"id": 9, "nodes": [11, 12, 13, 14, 11]},
    ]


def test_crossing_and_kerb_nodes_and_carriageway_areas_reach_the_road_mesh(tmp_path):
    path = tmp_path / "osm.json"
    elements = detail_elements()
    path.write_text(json.dumps({"elements": elements}), encoding="utf-8")
    data, stats = roads.build_roads(path)
    # One crossing mapped only as a node, one as a way through a crossing node: counted once.
    assert (stats["crossings"], stats["markedCrossings"]) == (2, 2)
    # The lowered node crossing and the two flush kerb nodes.
    assert stats["loweredKerbs"] == 3
    _, meshes, _ = decode(data)
    (paint,) = [mesh for mesh in meshes if mesh.material == "paint"]
    xs = paint.xz()[:, 0]
    assert ((xs > -22) & (xs < -18)).any()
    assert ((xs > 18) & (xs < 22)).any()
    query = SurfaceHeight(meshes, flat(1000, size=81, x_min=-80, z_min=-80))
    for z in (-2.8, 2.8):
        assert query.height(20, z) == pytest.approx(10 + ROAD_LIFT, abs=0.001)
        assert query.height(-20, z) == pytest.approx(10 + ROAD_LIFT + 0.03, abs=0.001)
        assert query.height(0, z) == pytest.approx(10 + ROAD_LIFT + KERB_HEIGHT, abs=0.001)
    path.write_text(json.dumps({"elements": elements[:-1]}), encoding="utf-8")
    assert stats["carriagewayM2"] == pytest.approx(
        roads.build_roads(path)[1]["carriagewayM2"] + 20 * (6.5 - 5.4), abs=0.5
    )


def test_parking_excludes_unmarked_crossings_with_and_without_asphalt():
    main = road(1, [(-60, 0), (60, 0)], [1, 2])
    linked = road(2, [(0, -8), (0, 8)], [3, 4], highway="footway", footway="crossing")
    detached = road(3, [(20, 6), (20, 10)], [5, 6], highway="footway", footway="crossing")
    layers = build_layers([main, linked, detached], AREA)
    assert layers.crossings == 1
    assert layers.parking_exclusions.equals(box(-2, -8, 2, 8).union(box(18, 6, 22, 10)))


def test_parking_excludes_filled_junction_corners():
    east = road(1, [(0, 0), (60, 0)], [2, 3])
    skew = road(2, [(0, 0), (40, 40)], [2, 4])
    back = road(3, [(-40, 40), (0, 0)], [5, 2])
    layers = build_layers([east, skew, back], AREA)
    assert layers.parking_exclusions.covers(Point(-1, -2.6))
    assert not layers.parking_exclusions.covers(Point(20, 0))
