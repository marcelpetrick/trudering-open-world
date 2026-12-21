# SPDX-License-Identifier: GPL-3.0-or-later
import json
import math
import unicodedata
from itertools import combinations, pairwise
from types import SimpleNamespace

import pytest
from shapely.geometry import LineString, Point, box

from pipeline import E, N, streetlife


def way(identifier, nodes, points, **tags):
    return {
        "type": "way",
        "id": identifier,
        "nodes": nodes,
        "geometry": [{"lon": x, "lat": z} for x, z in points],
        "tags": tags,
    }


def road(identifier, nodes, points, highway="residential", **tags):
    return way(identifier, nodes, points, highway=highway, **tags)


def crossing(identifier, nodes, points, kind, **tags):
    return way(
        identifier, nodes, points, highway="footway", footway="crossing", crossing=kind, **tags
    )


@pytest.fixture
def build(monkeypatch, tmp_path):
    monkeypatch.setattr(
        streetlife, "way_line", lambda points: LineString([(p["lon"], p["lat"]) for p in points])
    )

    def run(elements, footprints=(), *, spawn=(0, 0), radius=1000, **options):
        osm = tmp_path / "osm.json"
        osm.write_text(json.dumps({"elements": elements}), encoding="utf-8")
        return streetlife.build_streetlife(osm, footprints, spawn, radius=radius, **options)

    return run


def lines(document, width):
    return [item for item in document["markings"] if item["w"] == width]


# A primary road along x with a residential side road joining at the origin.
MAIN = road(1, [1, 2, 3], [(-100, 0), (0, 0), (100, 0)], "primary", maxspeed="50")
SIDE = road(2, [2, 4], [(0, 0), (0, 60)], maxspeed="30")


def test_centre_dashes_stop_short_of_the_junction(build):
    centre = [item for item in lines(build([MAIN, SIDE]), 0.12) if item.get("d") == [3, 6]]
    # Junction reach: the widest half width (6.5 / 2) plus 1 m.
    assert centre == [
        {"w": 0.12, "d": [3, 6], "p": [[-100, 0], [-4.25, 0]]},
        {"w": 0.12, "d": [3, 6], "p": [[4.25, 0], [100, 0]]},
        {"w": 0.12, "d": [3, 6], "p": [[0, 4.25], [0, 60]]},
    ]


def test_primary_gets_solid_edge_lines_and_residential_none(build):
    edges = [item for item in lines(build([MAIN, SIDE]), 0.12) if "d" not in item]
    cut = round(math.sqrt(4.25**2 - 2.95**2), 2)
    assert sorted(item["p"][0] + item["p"][-1] for item in edges) == [
        [-100, -2.95, -cut, -2.95],
        [-100, 2.95, -cut, 2.95],
        [cut, -2.95, 100, -2.95],
        [cut, 2.95, 100, 2.95],
    ]


def test_lane_lines_divide_the_width_parked_cars_leave(build):
    """A 6 m street parks on one side; its centre line moves 1 m away from the parked row."""
    street = road(5, [1, 2], [(0, 0), (50, 0)], width="6")
    markings = build([street])["markings"]
    assert sorted(mark["p"][0][1] for mark in markings) == [-2.7, 1, 2.7]


@pytest.mark.parametrize(
    ("width", "offsets"), [(4.9, []), (5, [0]), (5.9, [0]), (6, [-2.7, 0, 2.7])]
)
def test_carriageway_width_thresholds_for_centre_and_edge_lines(build, width, offsets):
    street = road(5, [1, 2], [(0, 0), (50, 0)], width=str(width), **{"parking:both": "no"})
    markings = build([street])["markings"]
    assert sorted(mark["p"][0][1] for mark in markings) == offsets
    assert [mark["d"] for mark in markings if "d" in mark] == ([[3, 6]] if offsets else [])


@pytest.mark.parametrize(
    ("tags", "count"),
    [
        ({}, 1),
        ({"lane_markings": "yes", "width": "4.9"}, 1),
        ({"lanes": "2", "maxspeed": "50"}, 1),
        ({"lanes": "2", "maxspeed": "30"}, 1),
        ({"highway": "tertiary"}, 1),
        ({"highway": "tertiary", "lane_markings": "no"}, 0),
        ({"oneway": "yes", "lanes": "2"}, 0),
        ({"highway": "tertiary", "oneway": "yes"}, 0),
        ({"highway": "tertiary", "oneway": "yes", "lanes": "2"}, 1),
    ],
)
def test_which_roads_get_lane_lines(build, tags, count):
    street = road(5, [1, 2], [(0, 0), (50, 0)], **{"highway": "residential", **tags})
    dashed = [item for item in build([street])["markings"] if item.get("d") == [3, 6]]
    assert len(dashed) == count


def test_four_lane_two_way_road_has_a_solid_centre_and_dashed_lanes(build):
    street = road(5, [1, 2], [(0, 0), (50, 0)], "secondary", lanes="4")
    lanes = lines(build([street]), 0.12)
    # 4 x 3.25 m: separators at -3.25, 0 and 3.25; edge lines 0.3 m inside 6.5.
    assert sorted((item["p"][0][1], item.get("d")) for item in lanes) == [
        (-6.2, None),
        (-3.25, [3, 6]),
        (0, None),
        (3.25, [3, 6]),
        (6.2, None),
    ]


def test_give_way_line_on_the_minor_arm(build):
    give_way = lines(build([MAIN, SIDE]), 0.5)
    # Travel north to the node: the line spans the right half, 0.5 m off the main edge.
    assert give_way == [{"w": 0.5, "d": [0.5, 0.25], "p": [[0, 3.75], [2.7, 3.75]]}]


def test_give_way_line_and_sign_clear_a_skew_main_road(build):
    # The side road meets the primary at 35 degrees; the bar must lie wholly outside it.
    document = build([MAIN, SKEW])
    main_road = LineString([(-100, 0), (100, 0)]).buffer(3.25)
    (bar,) = lines(document, 0.5)
    assert bar["d"] == [0.5, 0.25]
    assert 0.495 <= LineString(bar["p"]).distance(main_road) <= 0.51
    # The give-way sign stands 1 m farther back along the side road than the bar's centre.
    (sign,) = [sign for sign in document["signs"] if sign[3] == "205"]
    along_side = LineString([(0, 0), (49.15, 34.41)]).project(Point(sign[:2]))
    assert along_side == pytest.approx(math.hypot(*bar["p"][0]) + 1, abs=0.02)


def test_stop_line_at_a_signalled_skew_junction_clears_the_main_road(build):
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    document = build([MAIN, SKEW, node])
    main_road = LineString([(-100, 0), (100, 0)]).buffer(3.25)
    side = [item for item in lines(document, 0.5) if item["p"][0][1] > 0.5]
    assert len(side) == 1
    assert 0.995 <= LineString(side[0]["p"]).distance(main_road) <= 1.01


def test_equal_classes_get_no_give_way_line(build):
    other = road(1, [1, 2, 3], [(-100, 0), (0, 0), (100, 0)])
    assert lines(build([other, SIDE]), 0.5) == []


def test_one_way_minor_road_gets_a_full_width_line_or_none(build):
    towards = road(2, [4, 2], [(0, 60), (0, 0)], oneway="yes")
    away = road(2, [2, 4], [(0, 0), (0, 60)], oneway="yes")
    against = road(2, [4, 2], [(0, 60), (0, 0)], oneway="-1")
    assert [item["p"] for item in lines(build([MAIN, towards]), 0.5)] == [
        [[-1.35, 3.75], [1.35, 3.75]]
    ]
    assert lines(build([MAIN, away]), 0.5) == []
    assert lines(build([MAIN, against]), 0.5) == []


def test_zebra_crossing_stripes_and_cut(build):
    street = road(5, [1, 9, 2], [(0, 0), (30, 0), (60, 0)], "tertiary")
    zebra = crossing(
        7,
        [20, 9, 21],
        [(30, -8), (30, 0), (30, 8)],
        "uncontrolled",
        **{"crossing:markings": "zebra"},
    )
    document = build([street, zebra])
    assert lines(document, 4) == [{"w": 4, "d": [0.5, 0.5], "p": [[30, -3], [30, 3]]}]
    assert [item["p"] for item in lines(document, 0.12)] == [
        [[0, 0], [27, 0]],
        [[33, 0], [60, 0]],
        [[0, -2.7], [27, -2.7]],
        [[33, -2.7], [60, -2.7]],
        [[0, 2.7], [27, 2.7]],
        [[33, 2.7], [60, 2.7]],
    ]


def test_street_life_keeps_zebra_stripes_only_where_the_road_mesh_needs_them(build):
    street = road(5, [1, 2, 3, 4], [(0, 0), (20, 0), (40, 0), (60, 0)], "tertiary")
    left = crossing(7, [20, 2, 21], [(20, -8), (20, 0), (20, 8)], "zebra")
    right = crossing(8, [22, 3, 23], [(40, -8), (40, 0), (40, 8)], "zebra")
    baked_paint = box(18.5, -2.5, 21.5, -2)
    document = build([street, left, right], crossing_paint=baked_paint)
    assert lines(document, 4) == [{"w": 4, "d": [0.5, 0.5], "p": [[40, -3], [40, 3]]}]


@pytest.mark.parametrize(
    ("tags", "count"),
    [
        ({"crossing_ref": "zebra"}, 1),
        ({"crossing": "zebra"}, 1),
        ({"crossing": "marked"}, 1),
        ({"crossing": "marked", "crossing:markings": "yes"}, 1),
        ({"crossing": "marked", "crossing:markings": "dashes"}, 0),
    ],
)
def test_other_zebra_tags(build, tags, count):
    street = road(5, [1, 9, 2], [(0, 0), (30, 0), (60, 0)])
    zebra = crossing(7, [20, 9, 21], [(30, -8), (30, 0), (30, 8)], "uncontrolled")
    zebra["tags"].update(tags)
    assert len(lines(build([street, zebra]), 4)) == count


def test_unmarked_crossing_paints_nothing(build):
    street = road(5, [1, 9, 2], [(0, 0), (30, 0), (60, 0)], "tertiary")
    plain = crossing(7, [20, 9, 21], [(30, -8), (30, 0), (30, 8)], "unmarked")
    document = build([street, plain])
    assert [item["p"] for item in document["markings"]] == [
        [[0, 0], [30, 0], [60, 0]],
        [[0, -2.7], [60, -2.7]],
        [[0, 2.7], [60, 2.7]],
    ]


def test_markings_are_clipped_to_the_circle(build):
    street = road(5, [1, 2], [(0, 0), (200, 0)], "tertiary")
    assert [item["p"] for item in build([street], radius=100)["markings"]] == [
        [[0, 0], [100, 0]],
        [[0, -2.7], [99.96, -2.7]],
        [[0, 2.7], [99.96, 2.7]],
    ]


def test_lane_markings_fit_inside_the_drawn_asphalt(build):
    street = road(5, [1, 2], [(0, 0), (50, 0)], "tertiary")
    asphalt = box(10, -2.7, 40, 2.7)
    assert build([street], roadway=asphalt)["markings"] == [
        {"w": 0.12, "d": [3, 6], "p": [[10.06, 0], [39.94, 0]]}
    ]


def test_roads_outside_the_circle_and_footways_are_ignored(build):
    far = road(5, [1, 2], [(300, 0), (400, 0)], "tertiary")
    path = road(6, [3, 4], [(0, 0), (50, 0)], "footway")
    short = road(7, [5], [(0, 0)], "tertiary")
    assert build([far, path, short], radius=100)["markings"] == []


def test_manholes_every_40_m_clear_of_junctions(build):
    street = road(5, [1, 2], [(0, 0), (100, 0)])
    assert build([street])["manholes"] == [[20, 1.35], [60, -1.35]]
    # The junction reach (2.7 + 1 m) at x = 20 removes the first cover.
    cross = road(6, [3, 7, 4], [(20, -30), (20, 0), (20, 30)])
    street = road(5, [1, 7, 2], [(0, 0), (20, 0), (100, 0)])
    assert [20, 1.35] not in build([street, cross])["manholes"]


def test_manhole_spacing_runs_on_across_the_ways_of_one_street(build):
    first = road(5, [1, 2], [(0, 0), (40, 0)], name="Ahornstraße")
    second = road(6, [2, 3], [(40, 0), (100, 0)], name="Ahornstraße")
    assert build([first, second])["manholes"] == [[20, 1.35], [60, -1.35]]


def test_encode_is_compact_utf8_json():
    data = streetlife.encode({"markings": [], "name": "Straße"})
    assert data == '{"markings":[],"name":"Straße"}'.encode()


def signals(document, kind):
    return [item for item in document["signals"] if item["kind"] == kind]


TERTIARY = road(5, [1, 9, 2], [(0, 0), (30, 0), (60, 0)], "tertiary")
LIGHTS = crossing(7, [20, 9, 21], [(30, -8), (30, 0), (30, 8)], "traffic_signals")


def test_signalled_crossing_gets_car_and_pedestrian_lights(build):
    document = build([TERTIARY, LIGHTS])
    assert signals(document, "car") == [
        {"x": 27.5, "z": 3.6, "heading": 3.1416, "kind": "car", "group": 0},
        {"x": 32.5, "z": -3.6, "heading": 0.0, "kind": "car", "group": 0},
    ]
    assert signals(document, "ped") == [
        {"x": 30, "z": -3.6, "heading": 1.5708, "kind": "ped", "group": 0},
        {"x": 30, "z": 3.6, "heading": -1.5708, "kind": "ped", "group": 0},
    ]


def test_signalled_crossing_gets_stop_lines_and_dashed_sides(build):
    document = build([TERTIARY, LIGHTS])
    assert lines(document, 0.5) == [
        {"w": 0.5, "p": [[27, 0], [27, 3]]},
        {"w": 0.5, "p": [[33, 0], [33, -3]]},
    ]
    sides = [item for item in lines(document, 0.12) if item.get("d") == [0.5, 0.2]]
    assert [item["p"] for item in sides] == [[[28, -3], [28, 3]], [[32, -3], [32, 3]]]


def test_one_way_street_gets_one_car_light(build):
    street = road(5, [1, 9, 2], [(0, 0), (30, 0), (60, 0)], "tertiary", oneway="-1")
    cars = signals(build([street, LIGHTS]), "car")
    # Traffic runs toward -x; the road is 3 m wide, so the kerb is 1.5 m off.
    assert cars == [{"x": 32.5, "z": -2.1, "heading": 0.0, "kind": "car", "group": 0}]


def test_crossing_near_a_junction_signals_only_the_approach(build):
    main = road(1, [1, 9, 2, 3], [(-100, 0), (-10, 0), (0, 0), (100, 0)], "tertiary")
    cross = road(2, [4, 2, 5], [(0, -60), (0, 0), (0, 60)])
    lights = crossing(7, [20, 9, 21], [(-10, -8), (-10, 0), (-10, 8)], "traffic_signals")
    document = build([main, cross, lights])
    # The crossing serves the west arm; the junction lights the other three arms.
    assert signals(document, "car") == [
        {"x": -12.5, "z": 3.6, "heading": 3.1416, "kind": "car", "group": 0},
        {"x": 3.5, "z": -3.6, "heading": 0.0, "kind": "car", "group": 0},
        {"x": -3.3, "z": -3.5, "heading": -1.5708, "kind": "car", "group": 1},
        {"x": 3.3, "z": 3.5, "heading": 1.5708, "kind": "car", "group": 1},
    ]
    # A signalled junction gets no give-way lines.
    assert [item for item in lines(document, 0.5) if "d" in item] == []


def test_a_crossing_head_only_covers_a_junction_arm_in_the_same_group(build):
    # Eastbound traffic meets a crossing controlled with the primary-road junction on
    # its west, then a different junction where the eastbound lane is the main road.
    through = road(1, [1, 2, 9, 3, 4], [(-60, 0), (0, 0), (8, 0), (20, 0), (60, 0)])
    primary = road(2, [5, 2, 6], [(0, -60), (0, 0), (0, 60)], "primary")
    spur = road(3, [3, 7], [(20, 0), (20, -40)], "living_street")
    lights = crossing(7, [20, 9, 21], [(8, -8), (8, 0), (8, 8)], "traffic_signals")
    document = build([through, primary, spur, lights])
    assert [
        [node, group]
        for node, travel, group in document["signalApproaches"]
        if travel == 0 and node in (3, 9)
    ] == [[3, 0], [9, 1]]


def test_traffic_signals_node_at_a_junction(build):
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    document = build([MAIN, SIDE, node])
    assert signals(document, "car") == [
        {"x": -3.75, "z": 3.85, "heading": 3.1416, "kind": "car", "group": 0},
        {"x": 3.75, "z": -3.85, "heading": 0.0, "kind": "car", "group": 0},
        {"x": 3.3, "z": 3.75, "heading": 1.5708, "kind": "car", "group": 1},
    ]
    # Traffic lanes find their group by the node and the travel heading (from +x toward +z).
    # Each travel heading is half a turn from the facing of its light.
    assert document["signalApproaches"] == [[2, -1.5708, 1], [2, 0.0, 0], [2, 3.1416, 0]]
    assert lines(document, 0.5) == [
        {"w": 0.5, "p": [[-4.25, 0], [-4.25, 3.25]]},
        {"w": 0.5, "p": [[4.25, 0], [4.25, -3.25]]},
        {"w": 0.5, "p": [[0, 4.25], [2.7, 4.25]]},
    ]


def test_signal_groups_follow_the_main_road_of_the_junction(build):
    # Both roads run closer to x than to z, but they cross at 56 degrees: they need two groups.
    main = road(1, [1, 2, 3], [(-100, -30), (0, 0), (100, 30)], "primary", maxspeed="50")
    side = road(2, [2, 4], [(0, 0), (60, -50)])
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    groups = {
        (light["heading"], light["group"]) for light in signals(build([main, side, node]), "car")
    }
    assert groups == {(-2.8501, 0), (0.2915, 0), (-0.6947, 1)}


SKEW = road(2, [2, 9, 4], [(0, 0), (12.29, 8.6), (49.15, 34.41)])


def test_a_side_road_at_35_degrees_gets_its_own_group(build):
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    groups = {
        (light["heading"], light["group"]) for light in signals(build([MAIN, SKEW, node]), "car")
    }
    assert groups == {(3.1416, 0), (0.0, 0), (0.6106, 1)}
    # A signalled crossing 15 m up the side road takes the side road's group.
    lights = crossing(7, [20, 9, 21], [(7.7, 15.2), (12.29, 8.6), (16.9, 2)], "traffic_signals")
    document = build([MAIN, SKEW, lights])
    assert {light["group"] for light in document["signals"] if light["z"] > 5} == {1}


def test_a_crossing_on_another_way_of_the_side_street_takes_the_side_group(build):
    # OSM splits the side street at the junction approach: the crossing is on the outer way.
    # A decomposed "ä" (NFD) still names the same street.
    inner = road(2, [2, 8], [(0, 0), (0, 10)], name="Jägerweg")
    outer = road(
        3, [8, 9, 4], [(0, 10), (0, 20), (0, 60)], name=unicodedata.normalize("NFD", "Jägerweg")
    )
    lights = crossing(7, [20, 9, 21], [(-8, 20), (0, 20), (8, 20)], "traffic_signals")
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    document = build([MAIN, inner, outer, lights, node])
    assert {light["group"] for light in document["signals"] if light["z"] > 15} == {1}
    # Without a shared name, the outer way keeps the default group.
    del outer["tags"]["name"]
    document = build([MAIN, inner, outer, lights, node])
    assert {light["group"] for light in document["signals"] if light["z"] > 15} == {0}


def test_a_main_road_ending_at_a_t_junction_has_its_own_group(build):
    # The primary is the stem: nothing continues it, so the through road gets group 1.
    stem = road(1, [5, 2], [(0, 60), (0, 0)], "primary")
    through = road(2, [1, 2, 3], [(-100, 0), (0, 0), (100, 0)])
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    groups = {
        (light["heading"], light["group"]) for light in signals(build([stem, through, node]), "car")
    }
    assert groups == {(1.5708, 0), (3.1416, 1), (0.0, 1)}


def test_a_signalled_crossing_on_a_junction_node_builds(build):
    # The crossing node is the first node of the side road, the street it is read on. Its own
    # poles would stand on the primary and are dropped; the primary keeps its two lights.
    side = road(0, [2, 4], [(0, 0), (0, 60)])
    marked = {
        "type": "node",
        "id": 2,
        "tags": {"highway": "crossing", "crossing": "traffic_signals"},
    }
    document = build([MAIN, side, marked])
    assert [(light["heading"], light["group"]) for light in document["signals"]] == [
        (3.1416, 0),
        (0.0, 0),
    ]


def test_lights_at_a_crossing_on_a_road_along_z_share_one_group(build):
    street = road(5, [1, 9, 2], [(0, 0), (0, 30), (0, 60)], "tertiary")
    lights = crossing(7, [20, 9, 21], [(-8, 30), (0, 30), (8, 30)], "traffic_signals")
    document = build([street, lights])
    assert {light["group"] for light in document["signals"]} == {0}


def test_a_crossing_far_from_a_signalled_junction_keeps_its_own_axis(build):
    side = road(2, [2, 9, 4], [(0, 0), (0, 60), (0, 100)])
    lights = crossing(7, [20, 9, 21], [(-8, 60), (0, 60), (8, 60)], "traffic_signals")
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    document = build([MAIN, side, lights, node])
    assert {light["group"] for light in document["signals"] if light["z"] > 50} == {0}


def test_traffic_signals_node_on_a_plain_street_and_a_crossing_node(build):
    node = {"type": "node", "id": 9, "tags": {"highway": "traffic_signals"}}
    assert len(signals(build([TERTIARY, node]), "car")) == 2
    marked = {
        "type": "node",
        "id": 9,
        "tags": {"highway": "crossing", "crossing": "traffic_signals"},
    }
    document = build([TERTIARY, marked])
    assert (len(signals(document, "car")), len(signals(document, "ped"))) == (2, 2)
    loose = {"type": "node", "id": 99, "tags": {"highway": "traffic_signals"}}
    assert build([TERTIARY, loose])["signals"] == []


def test_a_signal_mapped_as_both_a_crossing_way_and_node_is_built_once(build):
    crossing_way = crossing(7, [20, 9, 21], [(30, -8), (30, 0), (30, 8)], "traffic_signals")
    crossing_node = {"type": "node", "id": 9, "tags": {"highway": "traffic_signals"}}
    document = build([TERTIARY, crossing_way, crossing_node])
    assert len(signals(document, "car")) == 2
    assert len(signals(document, "ped")) == 2
    assert document["signalNodes"] == [9]


def local_box(x0, z0, x1, z1):
    """A footprint in EPSG:25832 around local x0..x1, z0..z1."""
    return box(E + x0, N - z1, E + x1, N - z0)


LIT = road(5, [1, 2], [(0, 0), (100, 0)], lit="yes")


def test_lamps_every_30_m_on_alternating_sides(build):
    assert build([LIT])["lamps"] == [[15, 3.2, -1.5708], [45, -3.2, 1.5708], [75, 3.2, -1.5708]]


@pytest.mark.parametrize("lit", ["no", None])
def test_unlit_streets_get_no_lamps(build, lit):
    street = road(5, [1, 2], [(0, 0), (100, 0)], **({"lit": lit} if lit else {}))
    assert build([street])["lamps"] == []


def test_lamps_keep_clear_of_buildings_other_carriageways_and_each_other(build):
    house = local_box(44, -4, 46, -2)
    assert [lamp[0] for lamp in build([LIT], [house])["lamps"]] == [15, 75]
    twin = road(6, [3, 4], [(0, 1), (100, 1)], lit="yes")
    assert len(build([LIT, twin])["lamps"]) == 3
    cross = road(7, [5, 6], [(45, -30), (45, -10), (45, 30)][::2])
    assert [lamp[0] for lamp in build([LIT, cross])["lamps"]] == [15, 75]


def test_lamp_spacing_runs_on_across_the_ways_of_one_street(build):
    # One street split into two ways, the second drawn backwards, gives the same lamps as one way.
    first = road(5, [1, 2], [(0, 0), (40, 0)], lit="yes", name="Ahornstraße")
    second = road(6, [3, 2], [(100, 0), (40, 0)], lit="yes", name="Ahornstraße")
    assert build([first, second])["lamps"] == build([LIT])["lamps"]
    # The count runs the way of the street's first way, here toward -x.
    backwards = road(5, [2, 1], [(40, 0), (0, 0)], lit="yes", name="Ahornstraße")
    second = road(6, [2, 3], [(40, 0), (100, 0)], lit="yes", name="Ahornstraße")
    assert [lamp[0] for lamp in build([backwards, second])["lamps"]] == [85, 55, 25]
    # Ways of different streets keep their own count.
    other = road(6, [3, 2], [(100, 0), (40, 0)], lit="yes", name="Birkenweg")
    assert [lamp[0] for lamp in build([first, other])["lamps"]] == [15, 85, 55]


def test_lamps_take_the_width_of_the_way_they_stand_by(build):
    narrow = road(5, [1, 2], [(0, 0), (40, 0)], lit="yes", name="Ahornstraße")
    wide = road(6, [2, 3], [(40, 0), (100, 0)], "secondary", lit="yes", name="Ahornstraße")
    lamps = build([narrow, wide])["lamps"]
    assert [lamp[:2] for lamp in lamps] == [[15, 3.2], [45, -3.75], [75, 3.75]]


def test_mapped_lamps_replace_the_rule_on_their_street(build):
    lamp = {"type": "node", "id": 50, "lon": 10, "lat": 5, "tags": {"highway": "street_lamp"}}
    assert build([LIT, lamp])["lamps"] == [[10, 5, -1.5708]]
    assert build([lamp])["lamps"] == [[10, 5, 0]]


def lamp_node(x, z):
    return {"type": "node", "id": 50, "lon": x, "lat": z, "tags": {"highway": "street_lamp"}}


def test_mapped_lamps_on_the_carriageway_move_to_the_sidewalk(build):
    # REQ-018: the sidewalk edge of the 5.4 m street is 1.7 m away; the lamp stands 0.5 m beyond.
    assert build([LIT, lamp_node(10, 1)])["lamps"] == [[10, 3.2, -1.5708]]
    assert build([LIT, lamp_node(10, -1)])["lamps"] == [[10, -3.2, 1.5708]]
    # On the centreline the edge is 2.7 m away: moved to the right of the line.
    assert build([LIT, lamp_node(10, 0)])["lamps"] == [[10, 3.2, -1.5708]]


def test_mapped_lamps_in_buildings_or_far_from_the_sidewalk_are_dropped(build):
    # In a front garden house: dropped, and the rule lights the street.
    house = local_box(9, 4.5, 11, 6)
    assert build([LIT, lamp_node(10, 5)], [house])["lamps"] == build([LIT])["lamps"]
    # On the centre of a 6.5 m primary the edge is 3.25 m away: dropped.
    wide = road(5, [1, 2], [(0, 0), (100, 0)], "primary", lit="yes")
    assert build([wide, lamp_node(10, 0)])["lamps"] == build([wide])["lamps"]


def test_car_light_in_a_building_is_dropped_with_its_stop_line(build):
    house = local_box(27, 3.2, 28, 4)
    document = build([TERTIARY, LIGHTS], [house])
    assert [(light["x"], light["z"]) for light in signals(document, "car")] == [(32.5, -3.6)]
    assert lines(document, 0.5) == [{"w": 0.5, "p": [[33, 0], [33, -3]]}]


def junction_signs(document):
    return [sign for sign in document["signs"] if sign[3] in ("205", "306", "274.1")]


def test_zone_30_give_way_and_priority_signs(build):
    assert sorted(junction_signs(build([MAIN, SIDE]))) == sorted(
        [
            [-14.25, 3.85, 3.1416, "306"],
            [14.25, -3.85, 0.0, "306"],
            [3.3, 4.75, 1.5708, "205"],
            [-3.3, 7.25, -1.5708, "274.1"],
        ]
    )


def test_signs_and_pedestrian_lights_keep_off_carriageways_and_buildings(build):
    parallel = road(9, [90, 91], [(-50, 8), (50, 8)])
    codes = sorted(sign[3] for sign in junction_signs(build([MAIN, SIDE, parallel])))
    assert codes == ["205", "306", "306"]
    house = local_box(3, 4.5, 3.6, 5)
    codes = sorted(sign[3] for sign in junction_signs(build([MAIN, SIDE], [house])))
    assert codes == ["274.1", "306", "306"]
    island = road(9, [90, 91], [(0, 6), (60, 6)])
    assert signals(build([TERTIARY, LIGHTS, island]), "ped") == [
        {"x": 30, "z": -3.6, "heading": 1.5708, "kind": "ped", "group": 0}
    ]


def test_no_zone_sign_where_traffic_cannot_enter_and_no_signs_at_lights(build):
    leaving = road(2, [4, 2], [(0, 60), (0, 0)], maxspeed="30", oneway="yes")
    codes = [sign[3] for sign in junction_signs(build([MAIN, leaving]))]
    assert sorted(codes) == ["205", "306", "306"]
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    assert [sign[3] for sign in junction_signs(build([MAIN, SIDE, node]))] == ["274.1"]


PLATFORM = way(
    8,
    [30, 31, 32, 33, 30],
    [(10, 4), (20, 4), (20, 6), (10, 6), (10, 4)],
    highway="bus_stop",
    shelter="yes",
    bench="yes",
    bin="yes",
)


def test_bus_stop_platform_gets_shelter_bench_bin_and_sign(build):
    document = build([LIT, PLATFORM])
    assert document["busStops"] == [
        {"x": 15, "z": 5, "heading": 1.5708, "shelter": True, "bench": True, "bin": True}
    ]
    assert [12, 5, 3.1416, "224"] in document["signs"]


def test_bus_stop_node_without_extras(build):
    stop = {"type": "node", "id": 60, "lon": 30, "lat": -4, "tags": {"highway": "bus_stop"}}
    assert build([LIT, stop])["busStops"] == [
        {"x": 30, "z": -4, "heading": -1.5708, "shelter": False, "bench": False, "bin": False}
    ]


def test_bus_stop_on_the_carriageway_moves_to_the_kerb_or_is_dropped(build):
    stop = {"type": "node", "id": 60, "lon": 20, "lat": 1, "tags": {"highway": "bus_stop"}}
    document = build([LIT, stop])
    # 1 m beyond the 2.7 m half width, facing away from the road.
    assert document["busStops"] == [
        {"x": 20, "z": 3.7, "heading": 1.5708, "shelter": False, "bench": False, "bin": False}
    ]
    assert [17, 3.7, 3.1416, "224"] in document["signs"]
    # The stop on the centreline moves too: the sidewalk edge is 2.7 m away.
    stop["lat"] = 0
    assert [(s["x"], s["z"]) for s in build([LIT, stop])["busStops"]] == [(20, 3.7)]
    # A stop inside a building is dropped with its sign.
    stop["lat"] = 10
    document = build([LIT, stop], [local_box(18, 8, 22, 12)])
    assert (document["busStops"], [s for s in document["signs"] if s[3] == "224"]) == ([], [])


@pytest.mark.parametrize(
    ("tags", "height"), [({}, 1.2), ({"height": "2"}, 2.0), ({"height": "tall"}, 1.2)]
)
def test_hedges_follow_their_line(build, tags, height):
    hedge = way(9, [40, 41], [(0, 10), (30, 10)], barrier="hedge", **tags)
    assert build([hedge])["hedges"] == [{"p": [[0, 10], [30, 10]], "h": height}]


def test_hedges_and_fences_are_clipped_to_the_circle(build):
    hedge = way(9, [40, 41], [(0, 10), (30, 10)], barrier="hedge")
    fence = way(10, [42, 43], [(0, 12), (30, 12)], barrier="fence")
    document = build([hedge, fence], radius=20)
    assert document["hedges"] == [{"p": [[0, 10], [17.32, 10]], "h": 1.2}]
    assert document["fences"] == [{"p": [[0, 12], [16, 12]], "h": 1.0}]


def node(identifier, x, z, **tags):
    return {"type": "node", "id": identifier, "lon": x, "lat": z, "tags": tags}


def test_bollards_stand_where_mapped_and_bins_move_off_the_carriageway(build):
    # REQ-018: no object stands on the carriageway, so a bollard there moves to the sidewalk.
    assert build([LIT, node(61, 5, 0, barrier="bollard")])["bollards"] == [[5, 3]]
    assert build([LIT, node(61, 5, 6, barrier="bollard")])["bollards"] == [[5, 6]]
    bins = [
        node(62, 20, 1, amenity="waste_basket"),
        node(63, 25, 10, amenity="waste_basket"),
        node(64, 30, 5, amenity="waste_basket"),
    ]
    assert build([LIT, *bins], [local_box(24, 9, 26, 11)])["bins"] == [[20, 3.2], [30, 5]]


def test_benches_use_the_mapped_position_or_move_off_the_carriageway(build):
    benches = [
        node(62, 20, 1, amenity="bench"),
        node(63, 25, 10, amenity="bench"),
        node(64, 30, 5, amenity="bench"),
    ]
    assert build([LIT, *benches], [local_box(24, 9, 26, 11)])["benches"] == [[20, 3.3], [30, 5]]


def test_turnerstrasse_gate_uses_its_game_threshold_and_leaves_the_road_limit_alone(build):
    turner = road(21, [72, 73], [(-200, -20), (200, -20)], name="Turnerstraße", maxspeed="30")
    other_turner = road(23, [76, 77], [(-200, -30), (200, -30)], name="Turnerstraße", maxspeed="30")
    other = road(
        22,
        [74, 75],
        [(-200, 5), (200, 5)],
        "primary",
        name="Wasserburger Landstraße",
        maxspeed="50",
    )
    document = build([turner, other_turner, other])
    assert [
        (trap["street"], trap["x"], trap["z"], trap["limit"]) for trap in document["speedTraps"]
    ] == [
        ("Turnerstraße", -40, -20, 50),
        ("Wasserburger Landstraße", -40, 5, 50),
    ]
    assert [sign[3] for sign in document["signs"]] == ["274-50"]


def test_mapped_traffic_signs_stand_by_the_traffic_they_face(build):
    on_way = [
        node(9, 30, 0, traffic_sign="DE:205", direction="backward"),
        node(9, 30, 0, traffic_sign="DE:306;DE:1020-30"),
    ]
    beside = node(65, 40, -5, traffic_sign="DE:274[50]")
    unsupported = node(66, 50, -5, traffic_sign="DE:240")
    signed_path = way(67, [1, 2], [(0, -5), (60, -5)], highway="footway", traffic_sign="DE:274.1")
    document = build([TERTIARY, *on_way, beside, unsupported, signed_path])
    assert document["signs"] == [
        [30, -3.6, 0.0, "205"],
        [30, 3.6, 3.1416, "306"],
        [40, -5, 0.0, "274-50"],
    ]
    # With no street to stand by, a mapped sign is dropped.
    assert build([node(68, 0, 0, traffic_sign="DE:205")])["signs"] == []


def test_a_mapped_sign_replaces_the_generated_one_nearby(build):
    mapped = node(69, 5, 8, traffic_sign="DE:205")
    signs = [sign for sign in build([MAIN, SIDE, mapped])["signs"] if sign[3] == "205"]
    assert signs == [[5, 8, 1.5708, "205"]]
    # A mapped 306 for eastbound traffic leaves the generated 306 for westbound traffic.
    east = node(71, -14, 4, traffic_sign="DE:306")
    priority = [sign for sign in build([MAIN, SIDE, east])["signs"] if sign[3] == "306"]
    assert priority == [[-14, 4, 3.1416, "306"], [14.25, -3.85, 0.0, "306"]]


ARTERY = road(20, [70, 71], [(-200, 50), (200, 50)], "primary", maxspeed="50")


def test_speed_traps_face_both_directions_on_the_nearest_50_road(build):
    document = build([ARTERY])
    assert document["speedTraps"] == [
        {"x": -40, "z": 50, "heading": 0.0, "limit": 50, "reach": 10, "camera": [-40, 54.05]},
        {"x": 40, "z": 50, "heading": 3.1416, "limit": 50, "reach": 10, "camera": [40, 45.95]},
    ]
    assert [-60, 53.85, 3.1416, "274-50"] in document["signs"]
    assert [60, 46.15, 0.0, "274-50"] in document["signs"]


def test_speed_traps_take_the_other_carriageway_of_a_one_way_road(build):
    near = road(21, [72, 73], [(-200, -20), (200, -20)], "tertiary", maxspeed="50", oneway="yes")
    slow = road(22, [74, 75], [(-200, 5), (200, 5)], "tertiary", maxspeed="30")
    traps = build([ARTERY, near, slow])["speedTraps"]
    assert [(trap["x"], trap["z"], trap["heading"]) for trap in traps] == [
        (-40, -20, 0.0),
        (40, 50, 3.1416),
    ]


def test_speed_traps_move_away_from_buildings_junctions_and_bus_stops(build):
    house = local_box(-41, 53, -39, 55)
    assert [trap["x"] for trap in build([ARTERY], [house])["speedTraps"]] == [-50, 40]
    artery = road(20, [70, 76, 71], [(-200, 50), (-40, 50), (200, 50)], "primary", maxspeed="50")
    side = road(23, [76, 77], [(-40, 50), (-40, 100)])
    stop = {"type": "node", "id": 60, "lon": 40, "lat": 44, "tags": {"highway": "bus_stop"}}
    traps = build([artery, side, stop])["speedTraps"]
    assert [trap["x"] for trap in traps] == [-60, 50]


def test_speed_trap_gives_up_on_a_blocked_side_and_on_far_roads(build):
    terrace = local_box(-200, 52, 200, 56)
    assert [trap["x"] for trap in build([ARTERY], [terrace])["speedTraps"]] == [40]
    near = road(21, [72, 73], [(-200, -20), (200, -20)], "tertiary", maxspeed="50", oneway="yes")
    far = road(24, [78, 79], [(-200, 200), (200, 200)], "tertiary", maxspeed="50", oneway="-1")
    assert len(build([near, far])["speedTraps"]) == 1


def test_speed_traps_stop_at_two_cameras(build):
    # Three one-way roads 20 m from the spawn, driven 120 degrees apart: none runs with another.
    roads = []
    for k, angle in enumerate((0, 120, 240)):
        d = (math.cos(math.radians(angle)), math.sin(math.radians(angle)))
        middle = (-d[1] * 20, d[0] * 20)
        ends = [(middle[0] - d[0] * 300, middle[1] - d[1] * 300)]
        ends.append((middle[0] + d[0] * 300, middle[1] + d[1] * 300))
        roads.append(
            road(30 + k, [80 + 2 * k, 81 + 2 * k], ends, "tertiary", maxspeed="50", oneway="yes")
        )
    assert len(build(roads)["speedTraps"]) == 2


def test_speed_traps_stay_inside_the_slice(build):
    # The road runs 50 m from the centre; every gate 40 m or more along it lies beyond 60 m.
    document = build([ARTERY], radius=60)
    assert (document["speedTraps"], [s for s in document["signs"] if s[3] == "274-50"]) == ([], [])
    document = build([ARTERY], radius=70)
    assert len(document["speedTraps"]) == 2
    # Their 50 km/h signs stand 20 m before the gates, beyond the 70 m circle: left out.
    assert [s for s in document["signs"] if s[3] == "274-50"] == []


def test_speed_trap_needs_a_road(build):
    assert build([LIT])["speedTraps"] == []


def test_crossing_group_skips_a_near_junction_without_the_crossed_street():
    def street(name, start, rank=1):
        line = LineString([start, (start[0] + 10, start[1])])
        return SimpleNamespace(tags={"name": name}, rank=rank, width=6, line=line, nodes=(1, 2))

    crossed = street("Turnerstraße", (0, 0))
    item = SimpleNamespace(street=crossed, point=(5, 0))
    # The nearer signalled junction (5 m away) has no arm of the crossed street; the one
    # 20 m away has it as a side arm, which is signal group 1.
    arms = {
        50: [
            (street("Kreillerstraße", (5, 5), 2), 0, (1, 0), 1),
            (street("Ost", (5, 5)), 0, (0, 1), 1),
        ],
        51: [
            (street("Kreillerstraße", (5, 20), 2), 0, (1, 0), 1),
            (street("Turnerstraße", (5, 20)), 0, (0, 1), 1),
        ],
    }
    assert streetlife.crossing_group(item, arms, {50, 51}) == 1
    assert streetlife.crossing_group(item, arms, {50}) == 0


def test_line_parts_skips_empty_lines():
    assert list(streetlife.line_parts(LineString())) == []


def test_signals_node_skips_an_arm_that_traffic_only_leaves(build):
    node = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    leaving = road(2, [2, 4], [(0, 0), (0, 60)], oneway="yes")
    assert len(signals(build([MAIN, leaving, node]), "car")) == 2


def test_objects_outside_the_circle_are_dropped(build):
    lamp = {"type": "node", "id": 50, "lon": 150, "lat": 0, "tags": {"highway": "street_lamp"}}
    assert build([lamp], radius=100)["lamps"] == []
    street = road(5, [1, 9, 2, 3], [(0, 0), (150, 0), (160, 0), (200, 0)], "tertiary")
    lights = crossing(7, [20, 9, 21], [(150, -8), (150, 0), (150, 8)], "traffic_signals")
    # The side road reaches into the circle; its junction at x = 160 does not.
    side = road(6, [2, 4], [(160, 0), (60, 50)])
    sign = node(70, 150, -5, traffic_sign="DE:205")
    document = build([street, lights, side, sign], radius=100)
    assert (document["signals"], document["signs"]) == ([], [])


def test_priority_signs_are_not_repeated_within_80_m(build):
    main = road(1, [1, 2, 5, 3], [(-100, 0), (0, 0), (40, 0), (100, 0)], "primary")
    first = road(2, [2, 4], [(0, 0), (0, 60)])
    second = road(3, [5, 6], [(40, 0), (40, 60)])
    priority = [sign[:2] for sign in build([main, first, second])["signs"] if sign[3] == "306"]
    assert sorted(priority) == [[-14.25, 3.85], [14.25, -3.85]]


def test_crossbars_and_street_objects_follow_the_built_carriageway(build):
    road_shape = box(-100, -2, 100, 4)
    signal = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    main = MAIN | {"tags": MAIN["tags"] | {"lit": "yes"}}
    document = build([main, signal], roadway=road_shape)
    stop_lines = lines(document, streetlife.BAR_WIDTH)
    assert len(stop_lines) == 2
    assert min(min(z for _, z in mark["p"]) for mark in stop_lines) == -1.74
    assert all(road_shape.covers(LineString(mark["p"])) for mark in stop_lines)
    assert sorted(light["z"] for light in document["signals"]) == [-2.6, 4.6]
    assert document["lamps"]
    assert all(not road_shape.covers(Point(lamp[:2])) for lamp in document["lamps"])


def test_mapped_lamps_cannot_move_from_a_building_or_across_a_wide_road(build):
    road_shape = box(0, -5, 100, 5)
    house = local_box(9, 6, 11, 8)
    expected = build([LIT], [house], roadway=road_shape)["lamps"]
    elements = [LIT, lamp_node(10, 7), lamp_node(20, 0)]
    assert build(elements, [house], roadway=road_shape)["lamps"] == expected


@pytest.mark.parametrize(("edge", "position", "heading"), [(-2, -2.5, 1.5708), (4, 4.5, -1.5708)])
def test_mapped_lamp_on_exact_asphalt_edge_moves_outward(build, edge, position, heading):
    asphalt = box(0, -2, 100, 4)
    assert build([LIT, lamp_node(10, edge)], roadway=asphalt)["lamps"] == [[10, position, heading]]


def test_asymmetric_crossing_puts_pedestrian_heads_at_their_respective_edges(build):
    asphalt = box(0, -8, 60, 0.5)
    document = build([TERTIARY, LIGHTS], roadway=asphalt)
    assert [(pole["x"], pole["z"]) for pole in signals(document, "ped")] == [
        (30, -8.6),
        (30, 1.1),
    ]


@pytest.mark.parametrize(
    ("bounds", "positions"),
    [
        ((0, -12, 60, 3), [(30, 3.6)]),
        ((0, 1, 60, 3), [(30, 3.6)]),
        ((0, 4, 60, 8), []),
    ],
)
def test_pedestrian_head_requires_a_crossing_edge_on_its_side(build, bounds, positions):
    document = build([TERTIARY, LIGHTS], roadway=box(*bounds))
    assert [(pole["x"], pole["z"]) for pole in signals(document, "ped")] == positions


def test_nearby_crossing_poles_keep_half_a_metre_apart(build):
    street = road(5, [1, 9, 10, 2], [(0, 0), (30, 0), (30.2, 0), (60, 0)], "tertiary")
    other = crossing(8, [22, 10, 23], [(30.2, -8), (30.2, 0), (30.2, 8)], "traffic_signals")
    document = build([street, LIGHTS, other], roadway=box(0, -3, 60, 3))
    assert len(signals(document, "ped")) == 4
    poles = [(head["x"], head["z"]) for head in document["signals"]]
    assert min(math.dist(first, second) for first, second in combinations(poles, 2)) >= 0.5


@pytest.mark.parametrize(
    ("kind", "width", "clipped"),
    [("hedge", 0.8, 2.42), ("fence", 0.05, 2.04)],
)
def test_barrier_footprint_clears_the_drawn_carriageway(build, kind, width, clipped):
    asphalt = box(-25, -2, 25, 2)
    grazing = way(50, [3, 4, 5], [(-5, 3), (0, 2.03), (5, 3)], barrier=kind)
    rows = build([grazing], roadway=asphalt)[f"{kind}s"]
    assert sorted(min(z for _, z in row["p"]) for row in rows) == [clipped, clipped]
    footprints = [
        LineString([start, end]).buffer(width / 2, cap_style="flat")
        for row in rows
        for start, end in pairwise(row["p"])
    ]
    assert max(asphalt.intersection(part).area for part in footprints) == 0


def test_every_retained_signal_stop_has_its_fitted_bar(build, tmp_path):
    signal = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    source = tmp_path / "narrow-osm.json"
    source.write_text(json.dumps({"elements": [MAIN, signal]}), encoding="utf-8")
    document, stops = streetlife.streetlife_layers(
        source, [], (0, 0), roadway=box(-100, -2, 100, 0)
    )
    assert lines(document, 0.5) == [{"w": 0.5, "p": [[3, -0.26], [3, -1.74]]}]
    assert stops == {(2, 1, -1): 3}
    assert document["signalApproaches"] == [[2, 3.1416, 0]]
    assert signals(document, "car") == [
        {"x": 2.5, "z": -2.6, "heading": 0, "kind": "car", "group": 0}
    ]


@pytest.mark.parametrize(
    ("amenity", "key"), [("bicycle_parking", "bikeStands"), ("post_box", "postBoxes")]
)
def test_rich_city_point_placement(build, amenity, key):
    asphalt = box(-25, -3, 25, 3)
    objects = [
        node(20, -12, 4, amenity=amenity, name="München"),
        node(21, -6, 0, amenity=amenity),
        node(22, 6, 4, amenity=amenity),
        node(23, 12, 0, amenity=amenity),
        node(24, 110, 4, amenity=amenity),
        way(25, [91, 92], [(3, 8), (4, 8)], amenity=amenity),
    ]
    doc = build(
        objects,
        [local_box(5, 3.5, 7, 5), local_box(11, -4, 13, -3)],
        roadway=asphalt.union(box(10, -5, 14, 5)),
        radius=100,
    )
    assert doc[key] == [[-12, 4, 0], [-6, -3.5, 0]]


def test_rich_city_barrier_lengths_clear_footprints_and_carriageways(build):
    fence = way(50, [3, 4], [(-10, 4), (10, 4)], barrier="fence")
    hedge = way(51, [5, 6], [(-10, 4), (10, 4)], barrier="hedge")
    wall = way(52, [7, 8], [(-10, 4), (10, 4)], barrier="wall")
    doc = build([fence, hedge, wall], [local_box(-1, 3, 1, 5)], roadway=box(7, 2, 8, 6))
    assert {
        key: sum(LineString(row["p"]).length for row in doc[key]) for key in ("fences", "hedges")
    } == pytest.approx({"fences": 16.84, "hedges": 15.32})


@pytest.mark.parametrize(
    ("kind", "tags", "sides"),
    [
        ("residential", {"parking:left": "no"}, {1.99}),
        ("residential", {"parking:both:restriction": "no_stopping"}, set()),
        ("residential", {"parking:right:restriction": "no_parking"}, {-1.99}),
        ("primary", {"parking:both": "lane", "parking:right": "no"}, {-1.99}),
        ("primary", {"parking:both:orientation": "parallel"}, set()),
    ],
)
def test_rich_city_parking_uses_permitted_sides(build, kind, tags, sides):
    street = road(1, [1, 2], [(0, 0), (100, 0)], kind, width="6", **tags)
    cars = build([street], roadway=box(0, -3, 100, 3), spawn=(-100, 0))["parkedCars"]
    assert {z for _, z, _ in cars} == sides


def test_rich_city_excludes_the_whole_car_at_crossings_junctions_and_buildings(build):
    # Only one side fits on 6 m; the mapped left side keeps the exclusions there under test.
    street = road(
        1, [1, 2, 3, 4], [(0, 0), (12, 0), (46, 0), (100, 0)], width="6", **{"parking:left": "lane"}
    )
    side = road(2, [2, 6], [(12, 0), (12, 30)], width="6")
    plain = node(3, 46, 0, highway="crossing", crossing="unmarked")
    doc = build(
        [street, side, plain],
        [local_box(82, 2, 83, 2.4)],
        roadway=box(0, -3, 100, 3).union(box(9, 0, 15, 30)),
        parking_exclusions=box(26, -3, 27, -2.5),
        spawn=(63, -1.7),
    )
    assert doc["parkedCars"] == [[97, -1.99, 3.1416], [10.01, 12, 1.5708]]


def test_rich_city_parks_in_a_mapped_bay_only_where_the_whole_car_fits(build):
    street = road(1, [1, 2], [(0, 0), (100, 0)], "primary", **{"parking:right": "street_side"})
    assert build([street], spawn=(-100, 0))["parkedCars"] == []
    bay = box(8, 3.4, 17, 5.5).union(box(43, 3.4, 50, 5.1))
    doc = build([street], parking_area=bay, spawn=(-100, 0))
    assert doc["parkedCars"] == [[12, 4.49, 0]]


def test_rich_city_query_fetches_unnamed_objects_and_both_barrier_element_types():
    from tools.fetch_osm import QUERY

    selectors = {line.strip() for line in QUERY.splitlines()}
    assert {
        'node["highway"="street_lamp"];',
        'node["highway"="bus_stop"];',
        'way["highway"];',
        'node["amenity"~"^(bench|waste_basket|bicycle_parking|post_box)$"];',
        'node["barrier"];',
        'way["barrier"];',
    } <= selectors


def test_rich_city_parking_does_not_jump_to_the_road_beyond_a_verge(build):
    street = road(1, [1, 2], [(0, 0), (30, 0)], width="6", **{"parking:left": "no"})
    other = box(0, 3.1, 30, 5.5)
    roadway = box(0, -3, 30, 3).union(other)
    assert build([street], roadway=roadway, spawn=(-100, 0))["parkedCars"] == [[12, 1.99, 0]]
    assert build([street], roadway=other, spawn=(-100, 0))["parkedCars"] == []


def test_rich_city_leaves_the_driving_lane_clear_and_can_park_on_a_short_street(build):
    narrow = road(1, [1, 2], [(0, 0), (44, 0)], width="3.5")
    assert build([narrow], spawn=(-100, 0))["parkedCars"] == []
    short = road(2, [3, 4], [(0, 0), (20, 0)], width="6", **{"parking:right": "no"})
    assert build([short], spawn=(-100, 0))["parkedCars"] == [[10, -1.99, 3.1416]]


@pytest.mark.parametrize(
    "crossing_feature",
    [
        node(21, 12, 0, highway="crossing"),
        way(22, [31, 32], [(12, -6), (12, 6)], highway="cycleway", cycleway="crossing"),
    ],
)
def test_rich_city_parking_avoids_crossings_without_a_shared_road_node(build, crossing_feature):
    street = road(1, [1, 2], [(0, 0), (50, 0)], width="6", **{"parking:left": "no"})
    rows = build([street, crossing_feature], spawn=(-100, 0))["parkedCars"]
    assert rows == [[46, 1.99, 0]]


def test_parked_cars_keep_clear_of_every_traffic_lane():
    """A parked car is dropped when a traffic car on a lane centre line would touch it."""
    # One lane along x at z = 0, in the 0.1 m units of roadgraph.json.
    graph = {"unit": "0.1", "lanes": [{"p": [0, 0, 1000, 0]}]}
    cars = [[50.0, 1.94, 0.0], [50.0, -1.95, 0.0], [50.0, 2.6, 0.0], [150.0, 0.0, 0.0]]
    # 1.94 m touches; exactly 1.95 m and more is clear; a car past the lane end is clear.
    assert streetlife.clear_of_lanes(cars, graph) == [
        [50.0, -1.95, 0.0],
        [50.0, 2.6, 0.0],
        [150.0, 0.0, 0.0],
    ]


def test_clear_of_lanes_measures_to_the_nearest_segment_and_keeps_all_without_lanes():
    graph = {"unit": "0.1", "lanes": [{"p": [0, 0, 100, 0, 100, 100]}, {"p": [500, 500]}]}
    # Near the bend of the first lane (10, 0) -> (10, 10): 1.5 m from the second segment.
    assert streetlife.clear_of_lanes([[11.5, 5.0, 0.0]], graph) == []
    # A one-point lane has no segment and blocks nothing.
    assert streetlife.clear_of_lanes([[50.0, 50.0, 0.0]], graph) == [[50.0, 50.0, 0.0]]
    assert streetlife.clear_of_lanes([[1.0, 1.0, 0.0]], {"unit": "0.1", "lanes": []}) == [
        [1.0, 1.0, 0.0]
    ]
