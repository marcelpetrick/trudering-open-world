# SPDX-License-Identifier: GPL-3.0-or-later
import json
import math
import runpy
import sys

import pytest
from shapely.geometry import LineString, Point, box

from pipeline import E, N, roadgraph


def way(identifier, nodes, points, highway="residential", **tags):
    return {
        "type": "way",
        "id": identifier,
        "nodes": nodes,
        "geometry": [{"lon": x, "lat": z} for x, z in points],
        "tags": {"highway": highway, **tags},
    }


@pytest.fixture
def build(monkeypatch):
    monkeypatch.setattr(
        roadgraph, "way_line", lambda points: LineString([(p["lon"], p["lat"]) for p in points])
    )

    def run(elements, footprints=(), *, radius=1100, **options):
        return roadgraph.build_graph(elements, footprints, radius=radius, **options)

    return run


def lane_ending(document, x, z):
    """Return the index of the lane whose last point is (x, z) in decimetres."""
    (index,) = [i for i, lane in enumerate(document["lanes"]) if lane["p"][-2:] == [x, z]]
    return index


def lane_starting(document, x, z):
    (index,) = [i for i, lane in enumerate(document["lanes"]) if lane["p"][:2] == [x, z]]
    return index


@pytest.mark.parametrize(
    ("value", "kind", "speed"),
    [
        ("30", "residential", 30),
        (None, "residential", 30),
        (None, "unclassified", 30),
        (None, "primary", 50),
        (None, "tertiary", 50),
        (None, "living_street", 7),
        (None, "service", 20),
        (None, "motorway", 100),
        ("0", "residential", 30),
        ("DE:zone:30", "tertiary", 30),
        ("DE:zone20", "tertiary", 20),
        ("DE:urban", "secondary", 50),
        ("20 mph", "residential", 32),
        ("walk", "service", 7),
        ("none", "motorway", 130),
        ("signals", "secondary", 50),
    ],
)
def test_speed_limit_reads_maxspeed_or_the_class_default(value, kind, speed):
    assert roadgraph.speed_limit(value, kind) == speed


def test_offset_line_moves_to_the_right_of_travel():
    # x points east and z south, so the right of an eastbound line is +z.
    assert roadgraph.offset_line([(0, 0), (10, 0)], 1.35) == [(0, 1.35), (10, 1.35)]
    # A right turn: the inner corner lies 1 m from both legs.
    assert roadgraph.offset_line([(0, 0), (10, 0), (10, 10)], 1) == [
        (0, 1),
        (9, 1),
        (9, 10),
    ]
    assert roadgraph.offset_line([(0, 0), (0, 0), (10, 0)], 0) == [(0, 0), (10, 0)]


def test_offset_line_limits_the_mitre_at_a_hairpin():
    hairpin = roadgraph.offset_line([(0, 0), (10, 0), (0, 0.5)], -1)
    assert math.dist(hairpin[1], (10, 0)) == pytest.approx(2)
    # A full reversal keeps the offset of the first leg.
    assert roadgraph.offset_line([(0, 0), (10, 0), (0, 0)], 1)[1] == (10, 1)


def test_trimmed_cuts_both_ends_along_a_bent_line():
    assert roadgraph.trimmed([(0, 0), (10, 0), (10, 10)], 3, 2) == [(3, 0), (10, 0), (10, 8)]
    # Each end gives up at most 40 % of the 20 m.
    assert roadgraph.trimmed([(0, 0), (10, 0), (10, 10)], 30, 30) == [(8, 0), (10, 0), (10, 2)]


def test_vehicle_lanes_adjust_to_an_asymmetric_carriageway(build):
    street = way(10, [1, 2], [(0, 0), (24, 0)])
    drawn = box(0, -2, 24, 1.05)
    graph = build([street], roadway=drawn)
    forward, backward = graph["lanes"][:2]
    # Half a car width (0.9 m) inside the drawn edge at z = 1.05 m, and inside both box ends.
    assert forward["p"][:2] == [9, 2]
    assert forward["p"][-2:] == [231, 2]
    assert backward["p"] == build([street])["lanes"][1]["p"]


def test_a_fitted_lane_keeps_half_a_car_width_inside_wide_asphalt():
    # The mapped lane runs at z = 1.4 m, beyond the drawn edge at z = 1.05 m.
    surface = roadgraph.LaneSurface(box(0, -4, 24, 1.05))
    fitted = surface.fit([(0, 1.4), (24, 1.4)])
    assert {round(z, 3) for _, z in fitted} == {0.15}


def test_a_fitted_lane_on_asphalt_narrower_than_a_car_stays_just_inside():
    surface = roadgraph.LaneSurface(box(0, 0, 24, 1.2))
    fitted = surface.fit([(0, 1.4), (24, 1.4)])
    assert {round(z, 3) for _, z in fitted} == {1.08}


def test_a_short_path_that_would_collapse_onto_one_asphalt_corner_keeps_its_route():
    surface = roadgraph.LaneSurface(box(0, 0, 1, 1))
    assert surface.fit([(1.5, 1.5), (1.55, 1.55)]) == [(1.5, 1.5), (1.55, 1.55)]


def test_a_mapped_lane_far_from_drawn_asphalt_keeps_its_route(build):
    street = way(10, [1, 2], [(0, 0), (24, 0)])
    assert build([street], roadway=box(0, 5, 24, 7))["lanes"] == build([street])["lanes"]


def test_ways_that_continue_each_other_join_with_a_short_link(build):
    elements = [
        way(1, [1, 2], [(0, 0), (40, 0)]),
        way(2, [2, 3], [(40, 0), (80, 0)], maxspeed="50"),
    ]
    document = build(elements)
    first, _, second, _ = document["lanes"][:4]
    assert (first["p"], second["p"]) == ([0, 14, 390, 14], [410, 14, 800, 14])
    (link,) = first["next"]
    assert document["lanes"][link] == {
        "p": [390, 14, 394, 14, 398, 14, 402, 14, 406, 14, 410, 14],
        "v": 30,
        "j": 1,
        "next": [2],
    }


def test_two_way_street_has_a_right_hand_lane_each_way_and_turns_at_dead_ends(build):
    document = build([way(1, [1, 2], [(0, 0), (40, 0)])])
    forward, backward, turn_west, turn_east = document["lanes"]
    assert document["nodes"] == {"id": [1, 2], "xz": [0, 0, 400, 0]}
    assert forward == {"p": [0, 14, 400, 14], "v": 30, "to": 1, "next": [3]}
    assert backward == {"p": [400, -14, 0, -14], "v": 30, "to": 0, "next": [2]}
    # A U-turn in a 2 m wide loop at the dead end, at walking pace.
    assert turn_west["p"] == [0, -14, -10, -11, -14, -4, -14, 4, -10, 11, 0, 14]
    assert (turn_west["v"], turn_west["j"], turn_west["next"]) == (6, 0, [0])
    assert (turn_east["p"][:2], turn_east["p"][-2:]) == ([400, 14], [400, -14])
    assert turn_east["next"] == [1]


@pytest.mark.parametrize(
    ("tags", "points"),
    [
        ({"oneway": "yes"}, [0, 0, 400, 0]),
        ({"oneway": "-1"}, [400, 0, 0, 0]),
        ({"junction": "roundabout"}, [0, 0, 400, 0]),
        # Two lanes in one direction: the car keeps to the right-hand lane.
        ({"oneway": "yes", "lanes": "2"}, [0, 14, 400, 14]),
    ],
)
def test_one_way_street_has_one_lane_and_no_u_turn(build, tags, points):
    document = build([way(1, [1, 2], [(0, 0), (40, 0)], **tags)])
    assert document["lanes"] == [{"p": points, "v": 30, "to": int(points[0] == 0), "next": []}]


def test_motorway_is_one_way_unless_tagged_otherwise(build):
    one = build([way(1, [1, 2], [(0, 0), (40, 0)], "motorway")])
    two = build([way(1, [1, 2], [(0, 0), (40, 0)], "motorway", oneway="no")])
    assert (len(one["lanes"]), len(two["lanes"])) == (1, 4)


@pytest.mark.parametrize(
    "element",
    [
        way(1, [1, 2], [(0, 0), (40, 0)], "service", service="driveway"),
        way(1, [1, 2], [(0, 0), (40, 0)], "service", service="parking_aisle"),
        way(1, [1, 2], [(0, 0), (40, 0)], "track"),
        way(1, [1, 2], [(0, 0), (40, 0)], "pedestrian"),
        way(1, [1, 2], [(0, 0), (40, 0)], "footway"),
        way(1, [1, 2], [(0, 0), (40, 0)], access="private"),
        way(1, [1, 2], [(0, 0), (40, 0)], motor_vehicle="no"),
        way(1, [1], [(0, 0)]),
        way(1, [1, 2], [(0, 0), (0, 0)]),
        {"type": "node", "id": 5, "tags": {"highway": "residential"}},
    ],
)
def test_ways_without_car_traffic_get_no_lanes(build, element):
    assert build([element])["lanes"] == []


def test_speed_per_direction(build):
    tags = {"maxspeed": "30", "maxspeed:forward": "50"}
    document = build([way(1, [1, 2], [(0, 0), (40, 0)], "tertiary", oneway="no", **tags)])
    assert [lane["v"] for lane in document["lanes"][:2]] == [50, 30]


def test_road_is_cut_at_the_slice_edge(build):
    document = build([way(1, [1, 2, 3, 4], [(-300, 0), (0, 0), (50, 0), (300, 0)])], radius=100)
    assert document["lanes"][0]["p"] == [0, 14, 500, 14]
    assert document["nodes"]["id"] == [2, 3]


def t_junction(main="residential", side="residential", **side_tags):
    return [
        way(1, [1, 2, 3], [(-50, 0), (0, 0), (50, 0)], main),
        way(2, [2, 4], [(0, 0), (0, 50)], side, **side_tags),
    ]


def test_junction_lanes_stop_short_and_connect_every_way_but_back(build):
    document = build(t_junction())
    # Half of the widest arm (2.7 m) plus 1 m clear of the junction node.
    west_in = lane_ending(document, -37, 14)
    east_out = lane_starting(document, 37, 14)
    south_out = lane_starting(document, -14, 37)
    connectors = document["lanes"][west_in]["next"]
    assert sorted(document["lanes"][i]["next"][0] for i in connectors) == sorted(
        [east_out, south_out]
    )
    assert {document["lanes"][i]["j"] for i in connectors} == {1}
    # 3 roads, 2 lanes each; 6 turns at the junction and a U-turn at each of 3 dead ends.
    assert len(document["lanes"]) == 6 + 6 + 3


def test_turn_speed_follows_the_curve_radius(build):
    document = build(t_junction())
    west_in = lane_ending(document, -37, 14)
    speeds = {
        tuple(document["lanes"][i]["p"][-2:]): document["lanes"][i]["v"]
        for i in document["lanes"][west_in]["next"]
    }
    # Straight on keeps 30 km/h; the right turn has a radius of 2.35 m: sqrt(2 * 2.35) m/s.
    assert speeds == {(37, 14): 30, (-14, 37): 8}


def test_equal_roads_give_way_to_the_right(build):
    document = build(t_junction())
    west_in = lane_ending(document, -37, 14)
    east_in = lane_ending(document, 37, -14)
    south_in = lane_ending(document, 14, 37)
    # Eastbound cars have the side road on their right; northbound cars have the east arm.
    assert document["lanes"][west_in]["y"] == [south_in]
    assert "y" not in document["lanes"][east_in]
    assert document["lanes"][south_in]["y"] == [east_in]


def test_cross_roads_of_equal_roads_each_yield_to_the_right(build):
    cross = [
        way(1, [1, 2, 3], [(-50, 0), (0, 0), (50, 0)]),
        way(2, [4, 2, 5], [(0, -50), (0, 0), (0, 50)]),
    ]
    document = build(cross)
    west_in = lane_ending(document, -37, 14)
    south_in = lane_ending(document, 14, 37)
    east_in = lane_ending(document, 37, -14)
    north_in = lane_ending(document, -14, -37)
    assert document["lanes"][west_in]["y"] == [south_in]
    assert document["lanes"][south_in]["y"] == [east_in]
    assert document["lanes"][east_in]["y"] == [north_in]
    assert document["lanes"][north_in]["y"] == [west_in]


def test_minor_road_gives_way_to_the_main_road(build):
    document = build(t_junction(main="tertiary"))
    # The tertiary road is 6 m wide: the junction trim is 4 m.
    west_in = lane_ending(document, -40, 15)
    east_in = lane_ending(document, 40, -15)
    south_in = lane_ending(document, 14, 40)
    assert "y" not in document["lanes"][west_in]
    assert "y" not in document["lanes"][east_in]
    assert sorted(document["lanes"][south_in]["y"]) == sorted([west_in, east_in])


def test_two_minor_roads_at_a_main_road_give_way_to_the_right_among_themselves(build):
    elements = [
        way(1, [1, 2, 3], [(-50, 0), (0, 0), (50, 0)], "tertiary"),
        way(2, [2, 4], [(0, 0), (0, 50)]),
        way(3, [2, 5], [(0, 0), (0, -50)]),
    ]
    document = build(elements)
    west_in = lane_ending(document, -40, 15)
    east_in = lane_ending(document, 40, -15)
    south_in = lane_ending(document, 14, 40)
    north_in = lane_ending(document, -14, -40)
    assert sorted(document["lanes"][south_in]["y"]) == sorted([west_in, east_in])
    assert sorted(document["lanes"][north_in]["y"]) == sorted([west_in, east_in])


def test_short_road_keeps_most_of_its_length(build):
    elements = [
        way(1, [1, 2, 3], [(-50, 0), (0, 0), (50, 0)]),
        way(2, [2, 4], [(0, 0), (0, 5)]),
        way(3, [5, 4, 6], [(-50, 5), (0, 5), (50, 5)]),
    ]
    document = build(elements)
    # 5 m between two junctions: each end gives up 40 % at most, so 1 m is left.
    assert lane_starting(document, -14, 20) == lane_ending(document, -14, 30)


def test_graph_nodes_keep_the_osm_ids_in_order(build):
    document = build(t_junction())
    assert document["nodes"] == {"id": [1, 2, 3, 4], "xz": [-500, 0, 0, 0, 500, 0, 0, 500]}


def walk_points(document):
    xz = document["walk"]["xz"]
    return [(xz[i], xz[i + 1]) for i in range(0, len(xz), 2)]


def walk_edges(document):
    points = walk_points(document)
    edges = document["walk"]["e"]
    pairs = [
        (points[edges[i]], points[edges[i + 1]], edges[i + 2]) for i in range(0, len(edges), 3)
    ]
    return {(min(a, b), max(a, b), kind) for a, b, kind in pairs}


@pytest.mark.parametrize(
    ("tags", "sides"),
    [
        # Sidewalk centres: half the carriageway (2.7 m) plus half a 1.8 m sidewalk.
        ({"sidewalk": "both"}, {-36, 36}),
        ({"sidewalk:both": "yes"}, {-36, 36}),
        ({"sidewalk": "right"}, {36}),
        ({"sidewalk:left": "yes", "sidewalk:right": "no"}, {-36}),
        # No sidewalk tag: people walk at the roadside, 0.8 m beyond the edge.
        ({}, {-35, 35}),
        ({"sidewalk": "separate"}, set()),
        ({"sidewalk": "no"}, set()),
        ({"sidewalk:both": "no", "sidewalk:right": "yes"}, {36}),
    ],
)
def test_sidewalks_follow_the_tags(build, tags, sides):
    document = build([way(1, [1, 2], [(0, 0), (40, 0)], **tags)])
    assert {z for _, z in walk_points(document)} == sides
    assert all(kind == 0 for _, _, kind in walk_edges(document))


def test_generated_sidewalks_are_split_into_short_steps(build):
    document = build([way(1, [1, 2], [(0, 0), (40, 0)], sidewalk="right")])
    assert sorted(walk_points(document)) == [(x, 36) for x in (0, 100, 200, 300, 400)]


def test_mapped_footways_join_at_shared_nodes_and_crossings_are_marked(build):
    elements = [
        way(10, [11, 12], [(0, 0), (40, 0)], "footway", footway="sidewalk"),
        way(11, [12, 13], [(40, 0), (40, 10)], "footway", footway="crossing"),
        way(12, [13, 14], [(40, 10), (80, 10)], "pedestrian"),
    ]
    document = build(elements)
    assert walk_edges(document) == {
        ((0, 0), (400, 0), 0),
        ((400, 0), (400, 100), 1),
        ((400, 100), (800, 100), 0),
    }
    assert document["lanes"] == []


def test_mapped_sidewalk_replaces_the_roadside_path(build):
    elements = [
        way(1, [1, 2], [(0, 0), (40, 0)]),
        way(10, [11, 12], [(0, 3), (40, 3)], "footway", footway="sidewalk"),
    ]
    assert {z for _, z in walk_points(build(elements))} == {-35, 30}


def test_walking_paths_keep_out_of_buildings(build):
    house = box(E + 15, N - 5, E + 25, N - 3)
    document = build([way(1, [1, 2], [(-30, 0), (80, 0)], sidewalk="right")], [house])
    points = walk_points(document)
    # The 10 m steps that touch the house (x 10 to 30) are gone, with no point inside.
    kept = (-300, -200, -100, 0, 100, 300, 400, 500, 600, 700, 800)
    assert sorted(points) == [(x, 36) for x in kept]
    assert not any(house.contains(Point(E + x / 10, N - z / 10)) for x, z in points)
    assert ((100, 36), (300, 36), 0) not in walk_edges(document)


def test_short_walking_islands_are_dropped(build):
    lonely = way(10, [11, 12], [(500, 500), (520, 500)], "footway")
    assert build([lonely])["walk"] == {"xz": [], "e": []}


def test_loose_ends_snap_to_a_path_within_3_m(build):
    elements = [
        way(10, [11, 12], [(0, 0), (40, 0)], "footway"),
        way(11, [13, 14], [(42, 1), (80, 1)], "footway"),
        way(12, [15, 16], [(84, 1), (120, 1)], "footway"),
    ]
    edges = walk_edges(build(elements))
    assert ((400, 0), (420, 10), 0) in edges
    assert not any({(800, 10), (840, 10)} == {a, b} for a, b, _ in edges)


def test_junction_corners_and_arms_link_the_roadside_paths(build):
    document = build(t_junction())
    edges = walk_edges(document)
    # The paths end 3.7 m from the junction node, like the lanes.
    north_west, north_east = (-37, -35), (37, -35)
    south_west, south_east = (-37, 35), (37, 35)
    side_west, side_east = (-35, 37), (35, 37)
    corners = {north_west, north_east, south_west, south_east, side_west, side_east}
    links = {(a, b, kind) for a, b, kind in edges if {a, b} <= corners}
    assert links == {
        (south_west, side_west, 0),
        (side_east, south_east, 0),
        (north_west, north_east, 0),
        (north_west, south_west, 1),
        (north_east, south_east, 1),
        (side_west, side_east, 1),
    }


def test_corner_link_skips_an_arm_without_sidewalks(build):
    elements = [
        way(1, [1, 2, 3], [(-50, 0), (0, 0), (50, 0)]),
        way(2, [2, 4], [(0, 0), (0, 50)], "service"),
    ]
    edges = walk_edges(build(elements))
    # The service road has no paths; the south side runs across its mouth.
    assert ((-37, 35), (37, 35), 0) in edges


def walking_midpoints_on(roadway, document):
    return [
        ((a[0] + b[0]) / 20, (a[1] + b[1]) / 20)
        for a, b, kind in walk_edges(document)
        if kind == 0 and roadway.contains(Point((a[0] + b[0]) / 20, (a[1] + b[1]) / 20))
    ]


def test_walking_links_on_vehicle_asphalt_become_crossings_or_are_dropped(build):
    elements = [
        way(1, [1, 2, 3], [(-50, 0), (0, 0), (50, 0)]),
        way(2, [2, 4], [(0, 0), (0, 50)], "service"),
        # A footway that runs 20 m along the asphalt of a wider mapped carriageway.
        way(10, [11, 12], [(-40, -20), (40, -20)], "footway"),
    ]
    roadway = (
        LineString([(-50, 0), (50, 0)])
        .buffer(2.7, cap_style="flat")
        .union(LineString([(0, 0), (0, 50)]).buffer(1.75, cap_style="flat"))
        .union(box(-10, -21, 10, -19))
    )
    assert walking_midpoints_on(roadway, build(elements)) != []
    document = build(elements, roadway=roadway)
    edges = walk_edges(document)
    assert walking_midpoints_on(roadway, document) == []
    # The south roadside path crosses the mouth of the service road as a crossing link,
    # 0.1 m clear of the asphalt on both sides (1.85 m rounds to 18 dm).
    assert ((-18, 35), (18, 35), 1) in edges
    assert ((-37, 35), (-18, 35), 0) in edges
    assert ((18, 35), (37, 35), 0) in edges
    # The 20 m along the mapped carriageway are too long for a crossing: they are dropped.
    assert not any(-101 < (a[0] + b[0]) / 2 < 101 and a[1] == -200 for a, b, _ in edges)


def test_a_path_wholly_on_vehicle_asphalt_is_dropped(build):
    elements = [way(10, [11, 12], [(0, 0), (40, 0)], "footway")]
    assert build(elements, roadway=box(-5, -5, 45, 5))["walk"] == {"xz": [], "e": []}


def test_loose_ends_do_not_snap_across_vehicle_asphalt(build):
    elements = [
        way(10, [11, 12], [(0, 0), (40, 0)], "footway"),
        way(11, [13, 14], [(42, 1), (80, 1)], "footway"),
    ]
    edges = walk_edges(build(elements, roadway=box(40.5, -10, 41.5, 10)))
    assert not any({(400, 0), (420, 10)} == {a, b} for a, b, _ in edges)


def test_build_is_deterministic_and_compact(build):
    elements = t_junction(sidewalk="both")
    first = roadgraph.encode(build(elements))
    second = roadgraph.encode(build(list(reversed(elements))))
    assert first == second
    assert first.startswith(b'{"format":1,"unit":0.1,"nodes":')
    assert b" " not in first


def test_command_line_writes_the_graph(build, tmp_path, capsys, monkeypatch):
    raw = tmp_path / "raw"
    raw.mkdir()
    (raw / "osm.json").write_text(json.dumps({"elements": t_junction()}), encoding="utf-8")
    out = tmp_path / "out"
    roadgraph.main(["--raw", str(raw), "--out", str(out)])
    document = json.loads((out / "roadgraph.json").read_text(encoding="utf-8"))
    assert len(document["lanes"]) == 15
    assert capsys.readouterr().out.startswith("roadgraph.json: ")

    class House:
        footprint = box(E - 60, N - 60, E + 60, N + 60)

    (raw / "lod2").mkdir()
    monkeypatch.setattr(roadgraph, "read_buildings", lambda path: iter([House()]))
    roadgraph.main(["--raw", str(raw), "--out", str(out)])
    document = json.loads((out / "roadgraph.json").read_text(encoding="utf-8"))
    assert document["walk"] == {"xz": [], "e": []}


def test_point_along_needs_two_points():
    assert roadgraph.point_along([(0.0, 0.0)], 0) is None
    assert roadgraph.point_along([(0.0, 0.0), (10.0, 0.0)], 4) == (0, (4.0, 0.0))


def test_an_unshared_middle_node_does_not_split_the_way():
    piece = (1, {"highway": "residential"}, [1, 2, 3], [(0, 0), (5, 0), (10, 0)])
    (edge,) = roadgraph.split_edges([piece], set())
    assert (edge.start, edge.end, edge.points) == (1, 3, [(0, 0), (5, 0), (10, 0)])


def test_a_footway_of_one_repeated_point_makes_no_path(build):
    # The build fixture reads the test coordinates as local metres.
    assert list(roadgraph.runs(way(5, [1, 2], [(0, 0), (0, 0)], "footway"), 1100)) == [
        ([1, 2], [(0.0, 0.0), (0.0, 0.0)])
    ]
    assert list(roadgraph.mapped_paths([way(5, [1, 2], [(0, 0), (0, 0)], "footway")], 1100)) == []


def test_junction_links_join_only_near_corners_and_cross_only_two_sided_arms():
    arm = roadgraph.Arm
    arms = {
        1: [arm(0, True, 0.0, 1), arm(1, True, 1.0, 1), arm(2, True, 2.0, 1)],
        2: [arm(0, False, 0.0, 1)],
    }
    ends = {
        (0, True): {"right": (0.0, 0.0), "left": (1.0, 0.0)},
        (1, True): {"left": (100.0, 0.0)},
        (2, True): {"right": (5.0, 5.0)},
    }
    # Arm 0 to arm 1 is 100 m apart: no corner. Arm 1 has no right end. Only arm 0 has both
    # ends, so it alone gets a crossing. Arm 2 reaches arm 0 within the corner reach.
    assert list(roadgraph.junction_links(arms, ends)) == [
        ([(1.0, 0.0), (0.0, 0.0)], roadgraph.CROSSING),
        ([(5.0, 5.0), (1.0, 0.0)], roadgraph.WALK),
    ]


def test_points_closer_than_a_decimetre_make_no_extra_walking_edge():
    near = roadgraph.walk_document([([(0.0, 0.0), (0.01, 0.0), (100.0, 0.0)], roadgraph.WALK)])
    assert near == {"xz": [0, 0, 1000, 0], "e": [0, 1, roadgraph.WALK]}


def test_module_runs_as_a_script(tmp_path, capsys, monkeypatch):
    raw = tmp_path / "raw"
    raw.mkdir()
    (raw / "osm.json").write_text(json.dumps({"elements": t_junction()}), encoding="utf-8")
    out = tmp_path / "out"
    # The fresh module copy imports way_line from pipeline.osm, so the plain lines go there.
    monkeypatch.setattr(
        "pipeline.osm.way_line", lambda points: LineString([(p["lon"], p["lat"]) for p in points])
    )
    # As python -m pipeline.roadgraph --raw ... --out ..., which finds no imported copy.
    monkeypatch.delitem(sys.modules, "pipeline.roadgraph")
    monkeypatch.setattr(sys, "argv", ["roadgraph", "--raw", str(raw), "--out", str(out)])
    runpy.run_module("pipeline.roadgraph", run_name="__main__")
    document = json.loads((out / "roadgraph.json").read_text(encoding="utf-8"))
    assert len(document["lanes"]) == 15
    assert capsys.readouterr().out.startswith("roadgraph.json: ")
