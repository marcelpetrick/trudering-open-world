# SPDX-License-Identifier: GPL-3.0-or-later
"""Places for the missions: kinds, signs, visit points and the file on its own (REQ-050)."""

import hashlib
import json
import math
import struct
import unicodedata

import numpy as np
import pytest
from rasterio.warp import transform
from shapely.geometry import LineString, Polygon, box

from pipeline import E, N
from pipeline.shapes import gzip_bytes
from pipeline.shops import (
    HandMade,
    LeftOut,
    build_shops,
    centre,
    connected_lanes,
    is_sidewalk,
    place_kind,
    report,
    rings,
    town,
    update_world,
    walls,
)
from pipeline.trees import TREE_FIELDS

START = (-40.0, 2.0)
NO_POINT = "no free point beside a lane within 40 m in front of a wall"
LIFE_KEYS = [
    *("fences", "hedges", "lamps", "signs", "signals", "bollards", "bins", "benches"),
    *("bikeStands", "postBoxes", "busStops", "parkedCars"),
]
# The shop house stands south of the street; its front wall faces north (-z).
HOUSE = box(0, 8, 10, 18)


@pytest.fixture(autouse=True)
def schools(monkeypatch):
    """No hand-made schools, unless a test adds them."""
    table: dict[str, HandMade] = {}
    monkeypatch.setattr("pipeline.shops.SCHOOLS", table)
    return table


def lonlat(x, z):
    [lon], [lat] = transform("EPSG:25832", "EPSG:4326", [E + x], [N - z])
    return {"lon": lon, "lat": lat}


def node(x, z, number=1, **tags):
    return {"type": "node", "id": number, "tags": tags} | lonlat(x, z)


def outline(points, number=2, **tags):
    geometry = [lonlat(x, z) for x, z in points]
    return {"type": "way", "id": number, "tags": tags, "geometry": geometry}


def packed_rings(houses):
    shells = [list(house.exterior.coords)[:-1] for house in houses]
    data = b"".join(
        struct.pack("<H", len(shell)) + np.asarray(shell, "<f4").tobytes() for shell in shells
    )
    return struct.pack("<I", len(shells)) + data


def lane(x1, z1, x2, z2, following=()):
    return {"p": [round(v * 10) for v in (x1, z1, x2, z2)], "v": 30, "next": list(following)}


def walk(*edges, kind=0):
    flat = [round(v * 10) for edge in edges for v in edge]
    return {"xz": flat, "e": [v for i in range(len(edges)) for v in (2 * i, 2 * i + 1, kind)]}


STREET = [lane(-50, 1.5, 50, 1.5, [1]), lane(50, -1.5, -50, -1.5)]


def files(*, houses=(HOUSE,), lanes=STREET, paths=((-50, 4, 50, 4),), trees=(), **life):
    """The shipped files around one street along z = 0 with a sidewalk at z = 4."""
    empty = {key: [] for key in LIFE_KEYS}
    records = np.array([(x * 10, z * 10, 900) for x, z in trees], dtype=TREE_FIELDS)
    graph = {"unit": 0.1, "lanes": lanes, "walk": walk(*paths)}
    return {
        "collision": packed_rings(houses),
        "roadgraph": json.dumps(graph).encode(),
        "streetlife": json.dumps(empty | life).encode(),
        "trees": records.tobytes(),
    }


def shops(elements, world):
    data, places, left_out = build_shops(elements, world, START)
    assert json.loads(data) == {"format": 1, "places": places}
    return places, left_out


def visit(world, spot=(5, 10), mapped=()):
    """The visit point of a bakery in the house, or the reason why it is left out."""
    places, left_out = shops([node(*spot, shop="bakery", name="Bäckerei"), *mapped], world)
    if left_out:
        return left_out[0].reason
    return places[0]["visit"]["x"], places[0]["visit"]["z"]


@pytest.mark.parametrize(
    ("tags", "kind"),
    [
        ({"shop": "bakery"}, "bakery"),
        ({"shop": "supermarket"}, "supermarket"),
        ({"shop": "car_repair"}, "car_repair"),
        ({"shop": "car", "service": "dealer;repair"}, "car_repair"),
        ({"shop": "car", "service": "dealer"}, None),
        ({"shop": "car"}, None),
        ({"shop": "bicycle", "service": "repair"}, None),
        ({"amenity": "pharmacy"}, "pharmacy"),
        ({"amenity": "school"}, "school"),
        ({"building": "school"}, "school"),
        ({"amenity": "driving_school"}, None),
        ({"building": "yes"}, None),
        ({}, None),
    ],
)
def test_place_kind(tags, kind):
    assert place_kind(tags) == kind


def test_centre_of_a_node_a_way_and_an_element_without_geometry():
    assert centre(node(12, -7)) == pytest.approx((12, -7), abs=1e-3)
    square = [(0, 0), (10, 0), (10, 20), (0, 20), (0, 0)]
    assert centre(outline(square)) == pytest.approx((5, 10), abs=1e-3)
    assert centre({"type": "relation", "id": 3, "tags": {}}) is None


def test_rings_keep_the_outer_rings_only():
    courtyard = Polygon(list(box(2, 10, 4, 12).exterior.coords)[::-1])
    assert [
        ring.bounds for ring in rings(packed_rings([HOUSE, courtyard, box(20, 8, 30, 18)]))
    ] == [
        (0, 8, 10, 18),
        (20, 8, 30, 18),
    ]


def test_connected_lanes_ignore_the_driving_direction():
    lanes = [
        lane(0, 0, 9, 0, [1]),
        lane(9, 0, 20, 0),
        lane(5, 5, 9, 0, [1]),
        lane(50, 50, 60, 60, [4]),
        lane(60, 60, 70, 70),
    ]
    assert connected_lanes({"lanes": lanes}, 0) == {0, 1, 2}
    assert connected_lanes({"lanes": lanes}, 1) == {0, 1, 2}
    assert connected_lanes({"lanes": lanes}, 4) == {3, 4}


def test_a_shop_gets_its_nearest_wall_and_the_sidewalk_in_front_of_it():
    decomposed = unicodedata.normalize("NFD", "  Bäckerei   Müller 🥨 ")
    places, left_out = shops([node(5, 10, 77, shop="bakery", name=decomposed)], files())
    assert left_out == []
    assert places == [
        {
            "id": "node/77",
            "kind": "bakery",
            "name": "Bäckerei Müller 🥨",
            "x": 5,
            "z": 10,
            "sign": {"x": 5, "z": 8, "heading": round(-math.pi / 2, 4)},
            "visit": {"x": 5, "z": 4},
        }
    ]


def test_places_are_sorted_by_kind_and_id_and_stay_inside_the_area():
    elements = [
        outline([(1, 9), (9, 9), (9, 17), (1, 17), (1, 9)], 5, amenity="school", name="Schule"),
        node(6, 10, 9, shop="bakery", name="B"),
        node(5, 10, 3, shop="bakery", name="A"),
        node(4, 10, 4, amenity="pharmacy", name="Apotheke"),
        node(4, 10, 6, shop="florist", name="Blumen"),
        node(1500, 10, 7, shop="bakery", name="Outside"),
    ]
    places, left_out = shops(elements, files())
    assert [(place["id"], place["kind"]) for place in places] == [
        ("node/3", "bakery"),
        ("node/9", "bakery"),
        ("node/4", "pharmacy"),
        ("way/5", "school"),
    ]
    assert left_out == []


def test_places_without_a_name_or_a_house_are_left_out():
    elements = [
        node(5, 10, 1, building="school"),
        node(5, 10, 2, shop="bakery", name="  "),
        node(5, 28.1, 3, shop="bakery", name="Kiosk"),
        node(5, 27.9, 4, shop="bakery", name="Stand"),
    ]
    places, left_out = shops(elements, files())
    # The back wall is nearest to the stand but sees no street, so a side wall gets the sign.
    assert [(place["id"], place["sign"]) for place in places] == [
        ("node/4", {"x": 0, "z": 17.25, "heading": round(math.pi, 4)})
    ]
    assert left_out == [
        LeftOut("node/1", "school", "", "no name on the map"),
        LeftOut("node/2", "bakery", "", "no name on the map"),
        LeftOut("node/3", "bakery", "Kiosk", "no building within 10 m"),
    ]


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({}, (5, 4)),
        ({"trees": [(5, 4)]}, (4, 4)),
        ({"trees": [(5, 4.7)]}, (5, 4)),
        ({"lamps": [[5, 4, 0]]}, (4, 4)),
        ({"signs": [[5, 4, 0, "306"]]}, (4, 4)),
        ({"bollards": [[5, 4]]}, (4, 4)),
        ({"bins": [[5, 4]]}, (4, 4)),
        ({"benches": [[5, 4]]}, (4, 4)),
        ({"bikeStands": [[5, 4, 0]]}, (4, 4)),
        ({"postBoxes": [[5, 4, 0]]}, (4, 4)),
        ({"signals": [{"x": 5, "z": 4}]}, (4, 4)),
        ({"busStops": [{"x": 5, "z": 4}]}, (4, 4)),
        ({"parkedCars": [[5, 4, 0]]}, (2, 4)),
        ({"hedges": [{"p": [[5, 3], [5, 5]], "h": 1.2}]}, (4, 4)),
        # A small house on the sidewalk: 0.5 m beside it is too close, 1.5 m is free.
        ({"houses": [HOUSE, box(4.5, 3.5, 5.5, 5)]}, (3, 4)),
        # A closed fence makes a yard, even where a lane runs through it.
        ({"fences": [{"p": [[0, 0], [10, 0], [10, 5], [0, 5], [0, 0]], "h": 1}]}, (-1, 4)),
        # A fence between the sidewalk and the lane: only the lane itself is left.
        ({"fences": [{"p": [[-60, 3], [60, 3]], "h": 1}]}, (5, 1.5)),
        # The sidewalk beyond the end of the fence comes before the nearer lane.
        ({"fences": [{"p": [[-30, 3], [40, 3]], "h": 1}]}, (-31, 4)),
        # A row of houses between the sidewalk and the lane.
        ({"houses": [HOUSE, box(-60, 2.2, 60, 3)]}, NO_POINT),
        # A footpath more than 8 m from a lane does not count.
        ({"houses": [box(0, 20, 10, 30)], "paths": [(-50, 9.6, 50, 9.6)]}, (5, 1.5)),
        ({"houses": [box(0, 20, 10, 30)], "paths": [(-50, 9.4, 50, 9.4)]}, (5, 9.4)),
    ],
)
def test_the_visit_point_is_free_and_beside_a_lane(change, expected):
    depth = change.get("houses", [HOUSE])[0].bounds[1] + 2
    assert visit(files(**change), (5, depth)) == expected


SIDEWALK = {"highway": "path", "footway": "sidewalk", "foot": "designated"}


def test_a_mapped_path_is_a_sidewalk_that_comes_before_every_lane():
    def with_path(z, **tags):
        mapped = [outline([(-50, z), (50, z)], **SIDEWALK | tags)]
        return visit(files(paths=()), mapped=mapped)

    assert visit(files(paths=())) == (5, 1.5)
    # The points stand up to 1 m apart along the path.
    assert with_path(4) == pytest.approx((5, 4), abs=0.5)
    # The sidewalk across the street is farther away than both lanes.
    assert with_path(-4) == pytest.approx((5, -4), abs=0.5)
    assert with_path(4, access="private") == (5, 1.5)


@pytest.mark.parametrize(
    ("tags", "yard", "expected"),
    [
        (SIDEWALK, -7.5, (5, -11)),
        ({"highway": "path", "path": "sidewalk"}, -7.5, (5, -11)),
        ({"highway": "footway"}, -7.5, (5, -7.5)),
        # Within 15 m of the sign every path is good enough.
        (SIDEWALK, -6.5, (5, -6.5)),
    ],
)
def test_beyond_15_m_the_sidewalk_of_a_street_comes_before_a_path_in_a_yard(tags, yard, expected):
    world = files(lanes=[lane(-50, -13, 50, -13)], paths=[(-50, yard, 50, yard)])
    mapped = [outline([(-50, -11), (50, -11)], **tags)]
    assert visit(world, mapped=mapped) == pytest.approx(expected, abs=0.5)
    # Nobody walks to a workshop, and a school may lie on a path of its own.
    for kind in ("car_repair", "school"):
        _, found = sign_and_visit([node(5, 10, building=kind, shop=kind, name="W"), *mapped], world)
        assert found == (5, yard), kind


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({"highway": "path"}, True),
        ({"highway": "footway"}, True),
        (SIDEWALK | {"bicycle": "designated", "segregated": "yes"}, True),
        ({"highway": "footway", "access": "customers", "tunnel": "no", "layer": "0"}, True),
        ({"highway": "residential"}, False),
        ({"highway": "cycleway"}, False),
        ({"highway": "steps"}, False),
        ({"building": "yes"}, False),
        ({"highway": "footway", "footway": "crossing"}, False),
        ({"highway": "path", "path": "crossing"}, False),
        ({"highway": "footway", "access": "private"}, False),
        ({"highway": "footway", "access": "no"}, False),
        ({"highway": "path", "foot": "no"}, False),
        ({"highway": "path", "foot": "private"}, False),
        ({"highway": "footway", "area": "yes"}, False),
        ({"highway": "footway", "tunnel": "building_passage"}, False),
        ({"highway": "footway", "indoor": "yes"}, False),
        ({"highway": "footway", "bridge": "yes"}, False),
        ({"highway": "footway", "layer": "-1"}, False),
    ],
)
def test_is_sidewalk(tags, expected):
    assert is_sidewalk(tags) is expected


def test_a_crossing_of_the_walking_graph_is_no_sidewalk():
    world = files()
    graph = json.loads(world["roadgraph"])
    seen = []
    for kind in (0, 1):
        graph["walk"] = walk((5, 6, 5, -6), kind=kind)
        seen.append(visit(world | {"roadgraph": json.dumps(graph).encode()}))
    assert seen == [(5, 6), (5, 1.5)]


def test_a_sidewalk_point_stays_out_of_the_way_of_the_cars():
    # The middle of the nearest lane lies at z = 1.5.
    assert visit(files(paths=[(-50, 3.1, 50, 3.1)])) == (5, 3.1)
    assert visit(files(paths=[(-50, 2.9, 50, 2.9)])) == (5, 1.5)


def test_the_visit_point_lies_within_60_degrees_of_the_front_of_the_wall():
    def beside(z):
        # A short path beside the sign at (5, 8), nearer than the sidewalk in front of it.
        return visit(files(paths=[(-50, 3.5, 50, 3.5), (8, z, 12, z)]))

    # 3 m to the side: 56 degrees off the front at z = 6, and 63 degrees at z = 6.5.
    assert beside(6) == (8, 6)
    assert beside(6.5) == (5, 3.5)


def sign_and_visit(elements, world):
    [place], _ = shops(elements, world)
    return (place["sign"]["x"], place["sign"]["z"]), (place["visit"]["x"], place["visit"]["z"])


@pytest.mark.parametrize(
    ("north", "east", "sign", "expected"),
    [
        # Within 15 m the wall nearest to the shop wins, even with the longer way to its sidewalk.
        (-7, 12, (8.5, 8), (8.5, -7)),
        (-7.1, 12, (10, 9), (12, 9)),
        (-7.1, 25, (10, 9), (25, 9)),
        # Farther away the shortest way wins, whichever wall it starts at.
        (-7.2, 25.1, (10, 9), (25.1, 9)),
        (-7.1, 25.2, (8.5, 8), (8.5, -7.1)),
        # At the same distance the nearer wall wins.
        (-7.5, 25.5, (8.5, 8), (8.5, -7.5)),
    ],
)
def test_the_nearest_wall_wins_within_15_m_and_the_shortest_way_beyond(north, east, sign, expected):
    # The north wall is 1 m from the shop, the east wall 1.5 m.
    streets = [
        lane(-50, north - 3, east + 3, north - 3, [1]),
        lane(east + 3, north - 3, east + 3, 50),
    ]
    paths = [(-49.5, north, 8.5, north), (east, 9, east, 50)]
    world = files(lanes=streets, paths=paths)
    assert sign_and_visit([node(8.5, 9, shop="bakery", name="B")], world) == (sign, expected)


@pytest.mark.parametrize(
    ("kind", "street", "sidewalk", "expected"),
    [
        ("bakery", 1.5, 4, (5, 4)),
        # Only a car uses the point of a workshop, so it lies on the lane.
        ("car_repair", 1.5, 4, (5, 1.5)),
        ("car_repair", -7, -3, (5, -7)),
        ("car_repair", -7.1, -3, (5, -3)),
    ],
)
def test_a_workshop_takes_a_lane_within_15_m_of_its_sign_first(kind, street, sidewalk, expected):
    world = files(lanes=[lane(-50, street, 50, street)], paths=[(-50, sidewalk, 50, sidewalk)])
    assert sign_and_visit([node(5, 10, shop=kind, name="W")], world) == ((5, 8), expected)


def test_a_workshop_takes_the_lane_at_its_nearest_wall():
    # The lane behind the house is only 2 m from the back wall.
    ring = [lane(-50, 1.5, 50, 1.5, [1]), lane(50, 1.5, 50, 20, [2]), lane(50, 20, -50, 20)]
    world = files(lanes=ring)
    found = sign_and_visit([node(5, 10, shop="car_repair", name="W")], world)
    assert found == ((5, 8), (5, 1.5))


def test_a_hand_made_school_gets_its_name_and_its_street_front(schools):
    corners = [(1, 9), (9, 9), (9, 17), (1, 17), (1, 9)]
    # The street is 50 m from the front wall, and a second school has no name.
    world = files(lanes=[lane(-50, -41, 50, -41)], paths=[(-50, -42.9, 50, -42.9)])
    elements = [outline(corners, 5, building="school"), outline(corners, 6, building="school")]
    schools["way/5"] = HandMade("Turnerschule", (3, 7))
    places, left_out = shops(elements, world)
    assert places == [
        {
            "id": "way/5",
            "kind": "school",
            "name": "Turnerschule",
            "x": 5,
            "z": 13,
            "sign": {"x": 3, "z": 8, "heading": round(-math.pi / 2, 4)},
            "visit": {"x": 3, "z": -42.9},
        }
    ]
    assert left_out == [LeftOut("way/6", "school", "", "no name on the map")]


def test_a_hand_made_school_keeps_the_wall_that_its_front_names(schools):
    corners = [(1, 9), (9, 9), (9, 17), (1, 17), (1, 9)]
    school = [outline(corners, 5, building="school")]
    schools["way/5"] = HandMade("Turnerschule", (3, 7))
    # The sidewalk in the east is 20 m from its wall, the one in the north 30 m from the front.
    streets = [lane(-50, -25, 33, -25, [1]), lane(33, -25, 33, 50)]
    east = (30, 9, 30, 50)
    world = files(lanes=streets, paths=[(-50, -22, 20, -22), east])
    assert sign_and_visit(school, world) == ((3, 8), (3, -22))
    with pytest.raises(ValueError, match=r"^Turnerschule \(way/5\): no free point beside a lane"):
        build_shops(school, files(lanes=[lane(33, 5, 33, 50)], paths=[east]), START)


@pytest.mark.parametrize(
    ("element", "reason"),
    [
        (node(5, 10, 5, amenity="school"), "the map has no school with this ID in the area"),
        (
            outline([(1, 9), (9, 9), (9, 17), (1, 9)], 5, building="yes"),
            "the map has no school with this ID in the area",
        ),
        (
            outline([(1, 40), (9, 40), (9, 49), (1, 40)], 5, building="school"),
            "no building within 10 m",
        ),
    ],
)
def test_a_hand_made_school_that_the_map_loses_stops_the_build(schools, element, reason):
    schools["way/5"] = HandMade("Turnerschule", (3, 7) if "no building" not in reason else (3, 50))
    with pytest.raises(ValueError, match=r"^Turnerschule \(way/5\): ") as error:
        build_shops([element], files(), START)
    assert str(error.value) == (
        f"Turnerschule (way/5): {reason}. Check SCHOOLS in pipeline/shops.py against the map."
    )


def test_the_visit_point_lies_within_40_m():
    def street_at(z):
        return files(lanes=[lane(-50, z, 50, z)], paths=())

    assert visit(street_at(-31.9)) == (5, -31.9)
    assert visit(street_at(-32.1)) == NO_POINT


def test_a_street_without_a_link_to_the_start_does_not_count():
    island = lane(-20, 1.5, 20, 1.5)
    main = lane(-50, -60, 50, -60)
    world = files(lanes=[main, island], paths=())
    [_], left_out = build_shops([node(5, 10, shop="bakery", name="B")], world, (0, 1))[1:]
    assert left_out == []
    _, places, [left] = build_shops([node(5, 10, shop="bakery", name="B")], world, (0, -60))
    assert (places, left.reason) == ([], NO_POINT)


def test_a_wall_against_the_neighbour_gives_way_to_the_open_wall():
    # The shop stands 1 m from the wall that it shares with the next house.
    places, _ = shops(
        [node(9, 11, shop="bakery", name="B")], files(houses=[HOUSE, box(10, 8, 20, 18)])
    )
    assert places[0]["sign"] == {"x": 9, "z": 8, "heading": round(-math.pi / 2, 4)}
    assert places[0]["visit"] == {"x": 9, "z": 4}


def test_walker_and_car_cannot_reach_the_rim_of_the_area():
    around = town([], files(), START)
    assert around.free((994.9, 0))
    assert not around.free((995.1, 0))


def test_walls_are_sorted_long_enough_and_near():
    # A house with a 1.4 m step in its north-east corner; the south wall is 20 m away.
    house = Polygon([(0, 0), (8.6, 0), (8.6, 1.4), (10, 1.4), (10, 22), (0, 22)])
    found = list(walls(house, 9, 2))
    assert [(sign, normal) for sign, normal in found] == [
        (pytest.approx((10, 2.15)), pytest.approx((1, 0))),
        (pytest.approx((7.85, 0)), pytest.approx((0, -1))),
        (pytest.approx((0, 2)), pytest.approx((-1, 0))),
    ]
    assert list(walls(LineString([(0, 0), (1, 1)]).buffer(0.1), 0, 0)) == []


def test_report_counts_the_kinds_and_names_what_is_missing():
    places, _ = shops([node(5, 10, shop="bakery", name="B")], files())
    left_out = [LeftOut("way/8", "school", "", "no name on the map")]
    left_out.append(LeftOut("node/9", "bakery", "Müller", NO_POINT))
    assert report(places, left_out).splitlines() == [
        "Places for missions: bakery 1, supermarket 0, pharmacy 0, car_repair 0, school 0; "
        "2 left out",
        "  left out: school way/8 (unnamed): no name on the map",
        f"  left out: bakery node/9 Müller: {NO_POINT}",
    ]


def test_update_world_adds_one_file_and_one_manifest_entry(tmp_path, schools):
    raw, world = tmp_path / "raw", tmp_path / "world"
    raw.mkdir()
    world.mkdir()
    elements = [node(5, 10, shop="bakery", name="Bäckerei")]
    (raw / "osm.json").write_text(json.dumps({"elements": elements}), encoding="utf-8")
    names = {key: f"{key}.data" for key in ("collision", "roadgraph", "streetlife", "trees")}
    names["collision"] += ".gz"
    for key, data in files().items():
        (world / names[key]).write_bytes(gzip_bytes(data) if key == "collision" else data)
    manifest = {"spawn": {"player": [-40.0, 13.4, 2.0, -0.85]}, "files": names, "text": "für"}
    before = {path.name: path.read_bytes() for path in world.iterdir()}
    (world / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    text = update_world(raw, world)

    data = (world / "shops.json").read_bytes()
    checks = {"shops.json": {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}}
    expected = manifest | {"files": names | {"shops": "shops.json"}, "fileChecks": checks}
    written = (world / "manifest.json").read_bytes()
    assert written == (json.dumps(expected, ensure_ascii=False, indent=2) + "\n").encode()
    assert data == build_shops(elements, files(), START)[0]
    assert "Bäckerei".encode() in data
    assert text.startswith(f"shops.json: {len(data)} bytes\nPlaces for missions: bakery 1,")
    assert {path.name for path in world.iterdir()} == {*before, "manifest.json", "shops.json"}
    assert {name: (world / name).read_bytes() for name in before} == before
    # A second run changes nothing.
    assert update_world(raw, world) == text
    assert (world / "manifest.json").read_bytes() == written
    # A school that the map lost stops the command before it writes anything.
    schools["way/5"] = HandMade("Turnerschule", (3, 7))
    with pytest.raises(ValueError, match=r"^Turnerschule \(way/5\): the map has no school"):
        update_world(raw, world)
    assert (world / "manifest.json").read_bytes() == written
    assert (world / "shops.json").read_bytes() == data
