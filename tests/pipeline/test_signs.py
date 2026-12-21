# SPDX-License-Identifier: GPL-3.0-or-later
import json
import math

import pytest
from shapely.geometry import LineString, box

from pipeline import E, N, signs


def road(identifier, nodes, points, name=None, highway="residential", **tags):
    if name is not None:
        tags["name"] = name
    return {
        "type": "way",
        "id": identifier,
        "nodes": nodes,
        "geometry": [{"lon": x, "lat": z} for x, z in points],
        "tags": {"highway": highway, **tags},
    }


@pytest.fixture
def build(monkeypatch, tmp_path):
    monkeypatch.setattr(
        signs, "way_line", lambda points: LineString([(p["lon"], p["lat"]) for p in points])
    )

    def run(elements, footprints=(), *, radius=1000, **options):
        osm = tmp_path / "osm.json"
        osm.write_text(json.dumps({"elements": elements}), encoding="utf-8")
        return signs.build_signs(osm, footprints, radius=radius, **options)

    return run


def test_t_junction_uses_free_corner_and_nfc(build):
    main = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], "A\u0308hrenstraße")
    side = road(2, [2, 4], [(0, 0), (0, 20)], highway="service")
    blocked = box(E + 1, N - 5, E + 4, N - 1)
    assert build([main, side], [blocked]) == [
        {"x": -2.35, "z": 3.3, "plates": [{"name": "Ährenstraße", "heading": 0.0}]}
    ]


def test_lanes_set_the_width_of_a_four_lane_primary(build):
    main = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], "A", highway="primary", lanes="4")
    side = road(2, [2, 4], [(0, 0), (0, 20)], highway="service")
    # Four lanes of 3.25 m put the edge 6.5 m from the centreline, the post 0.6 m beyond.
    assert build([main, side]) == [{"x": 2.35, "z": 7.1, "plates": [{"name": "A", "heading": 0.0}]}]


def test_post_at_a_wider_junction_keeps_clear_of_the_drawn_asphalt(build):
    main = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], "A")
    side = road(2, [2, 4], [(0, 0), (0, 20)])
    drawn = box(-20, -5, 20, 5)
    assert build([main, side], roadway=drawn) == [
        {"x": 5.775, "z": 5.775, "plates": [{"name": "A", "heading": 0.0}]}
    ]
    assert build([main, side], roadway=box(-100, -100, 100, 100)) == []


def area(identifier, nodes, points, kind="residential"):
    return {
        "type": "way",
        "id": identifier,
        "nodes": nodes,
        "geometry": [{"lon": x, "lat": z} for x, z in points],
        "tags": {"area:highway": kind},
    }


def test_mapped_carriageway_polygon_sets_the_edge(build):
    main = road(1, [1, 2, 3], [(-30, 0), (0, 0), (30, 0)], "A")
    side = road(2, [2, 4], [(0, 0), (0, 20)], highway="service")
    outline = [(-30, -2.7), (30, -2.7), (30, 5), (-30, 5), (-30, -2.7)]
    carriageway = area(10, [11, 12, 13, 14, 11], outline)
    assert build([main, side, carriageway]) == [
        {"x": 2.35, "z": 5.6, "plates": [{"name": "A", "heading": 0.0}]}
    ]


def test_post_never_stands_in_a_polygon_that_does_not_fit(build):
    main = road(1, [1, 2, 3], [(-30, 0), (0, 0), (30, 0)], "A")
    side = road(2, [2, 4], [(0, 0), (0, 20)], highway="service")
    square = area(10, [11, 12, 13, 14, 11], [(0, -7), (7, -7), (7, 7), (0, 7), (0, -7)])
    island = area(20, [21, 22, 23, 21], [(-9, 9), (-8, 9), (-8, 8)], "traffic_island")
    open_line = area(30, [31, 32], [(-9, 1), (-9, 9)])
    tagged_node = {"type": "node", "id": 40, "tags": {"area:highway": "residential"}}
    assert build([main, side, square, island, open_line, tagged_node]) == [
        {"x": -2.35, "z": 3.3, "plates": [{"name": "A", "heading": 0.0}]}
    ]


def narrow_carriageway(x_from, x_to):
    # A fitting residential carriageway polygon whose edge is 2 m from the centreline.
    outline = [(x_from, -2), (x_to, -2), (x_to, 2), (x_from, 2), (x_from, -2)]
    return area(9, [11, 12, 13, 14, 11], outline)


@pytest.mark.parametrize("mapped", [False, True])
def test_polygon_far_from_the_junction_keeps_the_rule_4_edge(build, mapped):
    main = road(1, [1, 2, 3], [(-100, 0), (40, 0), (100, 0)], "A")
    side = road(2, [2, 4], [(40, 0), (40, 20)], highway="service")
    # The polygon ends 30 m before the junction: the edge there is 5.4 / 2 = 2.7 m.
    elements = [main, side] + [narrow_carriageway(-10, 10)] * mapped
    assert build(elements) == [{"x": 42.35, "z": 3.3, "plates": [{"name": "A", "heading": 0.0}]}]


def test_junction_inside_a_narrow_polygon_uses_its_edge(build):
    main = road(1, [1, 2, 3], [(-50, 0), (0, 0), (50, 0)], "A")
    side = road(2, [2, 4], [(0, 0), (0, 20)], highway="service")
    assert build([main, side, narrow_carriageway(-10, 10)]) == [
        {"x": 2.35, "z": 2.6, "plates": [{"name": "A", "heading": 0.0}]}
    ]


@pytest.mark.parametrize(
    ("junction", "post"),
    [
        # 2 m from the polygon: its 2 m edge applies. The east corner at z = 2.6 lies
        # beyond the polygon, inside the 2.7 m edge of rule 4, so the west corner wins.
        (12, {"x": 9.65, "z": 2.6}),
        # 2.01 m from the polygon: rule 4 applies.
        (12.01, {"x": 14.36, "z": 3.3}),
    ],
)
def test_polygon_edge_reaches_2_m_beyond_the_polygon(build, junction, post):
    main = road(1, [1, 2, 3], [(-100, 0), (junction, 0), (100, 0)], "A")
    side = road(2, [2, 4], [(junction, 0), (junction, 20)], highway="service")
    assert build([main, side, narrow_carriageway(-10, 10)]) == [
        {**post, "plates": [{"name": "A", "heading": 0.0}]}
    ]


def test_road_keeps_only_the_polygons_that_fit_it(monkeypatch):
    monkeypatch.setattr(
        signs, "way_line", lambda points: LineString([(p["lon"], p["lat"]) for p in points])
    )
    fits = box(-10, -2, 10, 2)
    square = box(-3, -6, 3, 6)
    elsewhere = box(-10, 10, 10, 15)
    main = road(1, [1, 2], [(-50, 0), (50, 0)], "A")
    (built,) = signs.read_roads([main], [fits, square, elsewhere])
    assert (built.width, built.areas) == (5.4, [fits])


def test_rule_4_edge_holds_right_past_the_polygon_end(build):
    main = road(1, [1, 2, 3], [(-100, 0), (12, 0), (100, 0)], "A")
    side = road(2, [2, 4], [(12, 0), (12, 20)], highway="service", width="1")
    # The 1 m polygon edge puts all four corners 1.6 m from the centreline, at
    # x = 10.9 and 13.1. Both lie past the polygon end (x = 10), inside the 2.7 m
    # edge of rule 4, so the junction gets no post.
    outline = [(-10, -1), (10, -1), (10, 1), (-10, 1), (-10, -1)]
    assert build([main, side, area(9, [11, 12, 13, 14, 11], outline)]) == []


@pytest.mark.parametrize(("gap", "posts"), [(0.02, 0), (0.06, 1)])
def test_post_keeps_its_radius_clear_of_carriageway_polygons(build, gap, posts):
    east = road(1, [1, 2], [(0, 0), (20, 0)], "A")
    north = road(2, [1, 3], [(0, 0), (0, 20)], "B")
    # A mapped carriageway away from both centrelines, its west edge `gap` east of (3.3, 3.3).
    west = 3.3 + gap
    outline = [(west, 3), (9, 3), (9, 9), (west, 9), (west, 3)]
    assert len(build([east, north, area(10, [11, 12, 13, 14, 11], outline)])) == posts


def test_cross_caps_names_and_aligns_plates(build):
    east_west = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], "A-Straße; B-Straße")
    north_south = road(2, [4, 2, 5], [(0, -20), (0, 0), (0, 20)], "Z-Weg", width="8")
    crossing = {
        "x": 4.6,
        "z": 3.3,
        "plates": [
            {"name": "A-Straße; B-Straße", "heading": 0.0},
            {"name": "Z-Weg", "heading": 1.570796},
        ],
    }
    assert build([east_west, north_south]) == [crossing]
    assert build([north_south, east_west]) == [crossing]


def test_way_with_two_names_meeting_an_unnamed_road_gets_one_plate(build):
    # REQ-016 rule (2): the `name` value is one street, even with a semicolon in it.
    named = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], " A-Straße;B-Straße ")
    unnamed = road(2, [4, 2, 5], [(0, -20), (0, 0), (0, 20)])
    assert build([named, unnamed]) == [
        {"x": 3.3, "z": 3.3, "plates": [{"name": "A-Straße;B-Straße", "heading": 0}]}
    ]
    assert build([named]) == []


def test_deduplication_prefers_two_named_streets(build):
    main = road(1, [1, 2, 3, 4, 5], [(-20, 0), (0, 0), (7, 0), (15, 0), (30, 0)], "A")
    anonymous = road(2, [2, 6], [(0, 0), (0, -20)], highway="service")
    branch = road(3, [3, 7], [(7, 0), (7, 20)], "B")
    distant = road(4, [4, 8], [(15, 0), (15, 20)], "C")
    assert build([main, anonymous, branch, distant]) == [
        {
            "x": 10.3,
            "z": 3.3,
            "plates": [{"name": "A", "heading": 0}, {"name": "B", "heading": 1.570796}],
        },
        {
            "x": 18.3,
            "z": 3.3,
            "plates": [{"name": "A", "heading": 0}, {"name": "C", "heading": 1.570796}],
        },
    ]


def test_posts_keep_8_m_apart_at_staggered_side_streets(build):
    # Side streets leave on opposite sides with junction centres exactly 8 m apart.
    main = road(1, [1, 2, 3, 4], [(-20, 0), (0, 0), (8, 0), (30, 0)], "A")
    north = road(2, [2, 5], [(0, 0), (0, 20)], "B")
    south = road(3, [3, 6], [(8, 0), (8, -20)], "C")
    # The first free corner of the south junction, (4.7, -3.3), is 6.75 m from (3.3, 3.3).
    assert build([main, north, south]) == [
        {
            "x": 3.3,
            "z": 3.3,
            "plates": [{"name": "A", "heading": 0.0}, {"name": "B", "heading": 1.570796}],
        },
        {
            "x": 11.3,
            "z": -3.3,
            "plates": [{"name": "A", "heading": 0.0}, {"name": "C", "heading": 1.570796}],
        },
    ]
    # With its far corner built over, the south junction keeps only (4.7, -3.3). The north post
    # moves to its other free corner, 10.37 m away, so both junctions keep a post. The post of
    # a distant junction stays where it is.
    far_corner = box(E + 10, N + 2, E + 13, N + 5)
    distant = [
        road(4, [8, 0, 9], [(80, 0), (100, 0), (120, 0)], "D"),
        road(5, [0, 7], [(100, 0), (100, 20)], "E"),
    ]
    assert [
        (sign["x"], sign["z"]) for sign in build([main, north, south, *distant], [far_corner])
    ] == [(103.3, 3.3), (-3.3, 3.3), (4.7, -3.3)]
    # With the other north corner built over too, the north post cannot move and the south
    # junction gets no post.
    west_corner = box(E - 5, N - 5, E - 2, N - 2)
    assert [
        (sign["x"], sign["z"]) for sign in build([main, north, south], [far_corner, west_corner])
    ] == [(3.3, 3.3)]


def test_skips_disconnected_continuations_and_blocked_sites(build):
    east_west = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], "Å")
    same_name = road(2, [2, 4], [(0, 0), (0, 20)], "A\u030a")
    overpass = road(3, [5, 6, 7], [(0, -20), (0, 0), (0, 20)], "Z")
    assert build([east_west, same_name, overpass]) == []
    joined = road(4, [8, 2, 9], [(0, -20), (0, 0), (0, 20)], "Z")
    assert build([east_west, joined], [box(E - 10, N - 10, E + 10, N + 10)]) == []
    assert build([east_west, joined], radius=3) == []


def test_skips_outside_slice_and_avoids_nearby_unconnected_road(build):
    main = road(1, [1, 2, 3], [(0, 0), (20, 0), (40, 0)], "A")
    side = road(2, [4, 2, 5], [(20, -20), (20, 0), (20, 20)], "B")
    nearby = road(3, [6, 7], [(23, 3), (40, 3)], highway="service")
    assert build([main, side, nearby], radius=15) == []
    assert build([main, side, nearby]) == [
        {
            "x": 16.7,
            "z": 3.3,
            "plates": [
                {"name": "A", "heading": 0},
                {"name": "B", "heading": round(math.pi / 2, 6)},
            ],
        }
    ]


def test_straight_name_change_places_post_on_roadside(build):
    before = road(1, [1, 2], [(-20, 0), (0, 0)], "A", width="unknown")
    after = road(2, [2, 3], [(0, 0), (20, 0)], "B", width="NaN")
    driveway = road(3, [3, 4], [(20, 0), (20, 10)], highway="service", service="driveway")
    assert build([before, after, driveway]) == [
        {
            "x": 0.0,
            "z": 3.3,
            "plates": [{"name": "A", "heading": 0.0}, {"name": "B", "heading": 0.0}],
        }
    ]


@pytest.mark.parametrize("bend", [1, 3, 5, 9.9])
def test_slight_bend_name_change_stays_at_roadside(build, bend):
    before = road(1, [1, 2], [(-20, 0), (0, 0)], "A", width="3.6")
    angle = math.radians(bend)
    after = road(
        2, [2, 3], [(0, 0), (20 * math.cos(angle), 20 * math.sin(angle))], "B", width="4.6"
    )
    (sign,) = build([before, after])
    # The post stands on the bisector, 0.6 m beyond the wider road's edge.
    assert math.hypot(sign["x"], sign["z"]) == pytest.approx(2.9 / math.cos(angle / 2), abs=1e-3)
    assert sign["plates"] == [
        {"name": "A", "heading": 0.0},
        {"name": "B", "heading": round(angle, 6)},
    ]
    if bend == 1:
        assert (sign["x"], sign["z"]) == (-0.025, 2.9)


def test_t_junction_skips_the_near_straight_side(build):
    # The main road bends 5° at the side street, so its far side is near straight.
    angle = math.radians(175)
    main = road(1, [1, 2, 3], [(20, 0), (0, 0), (20 * math.cos(angle), 20 * math.sin(angle))], "A")
    side = road(2, [2, 4], [(0, 0), (0, -20)], highway="service")
    assert build([main, side]) == [
        {"x": -2.35, "z": -3.107, "plates": [{"name": "A", "heading": round(angle, 6)}]}
    ]


@pytest.mark.parametrize(("bend", "x"), [(10.1, -0.451), (12, -0.536), (30, -1.367)])
def test_bend_beyond_tolerance_uses_the_nearer_bisector(build, bend, x):
    # Roads 3 m and 9 m wide: the inner corner would stand 17.4 m away at 10.1°.
    before = road(1, [1, 2], [(-20, 0), (0, 0)], "A", width="3")
    angle = math.radians(bend)
    after = road(2, [2, 3], [(0, 0), (20 * math.cos(angle), 20 * math.sin(angle))], "B", width="9")
    (sign,) = build([before, after])
    # On the bisector, 0.6 m beyond the wider road's edge (4.5 m + 0.6 m).
    assert (sign["x"], sign["z"]) == (x, 5.1)
    assert math.hypot(x, 5.1) == pytest.approx(5.1 / math.cos(angle / 2), abs=1e-3)


def test_right_angle_with_unequal_widths_uses_the_inner_corner(build):
    # The inner corner is 5.52 m away, the bisector point 7.21 m.
    wide = road(1, [1, 2], [(0, 0), (20, 0)], "A", width="9")
    narrow = road(2, [1, 3], [(0, 0), (0, 20)], "B", width="3")
    assert [(sign["x"], sign["z"]) for sign in build([wide, narrow])] == [(2.1, 5.1)]


def test_plates_name_the_two_arms_bounding_a_skewed_corner(build):
    # Arms at 0°, 90° and 355° with widths of 3 m, 9 m and 3 m: the wide 90° arm pulls the
    # corner towards the 0° arm, so the 355° arm faces the post more than the 90° arm does.
    east = road(1, [1, 2], [(0, 0), (20, 0)], "A", width="3")
    south = road(2, [1, 3], [(0, 0), (0, 20)], "B", width="9")
    skew = math.radians(355)
    slant = road(3, [1, 4], [(0, 0), (20 * math.cos(skew), 20 * math.sin(skew))], "C", width="3")
    assert build([east, south, slant]) == [
        {
            "x": 5.1,
            "z": 2.1,
            "plates": [{"name": "A", "heading": 0.0}, {"name": "B", "heading": 1.570796}],
        }
    ]


@pytest.mark.parametrize(("gap", "x"), [(0.3, -2.35), (0.65, 2.35)])
def test_plates_keep_clear_of_buildings(build, gap, x):
    main = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], "A")
    side = road(2, [2, 4], [(0, 0), (0, 20)], highway="service")
    wall = box(E + 2.35 + gap, N - 6, E + 6, N - 3)
    assert build([main, side], [wall]) == [
        {"x": x, "z": 3.3, "plates": [{"name": "A", "heading": 0.0}]}
    ]


def test_reflex_corner_is_never_used(build):
    east = road(1, [1, 2], [(0, 0), (20, 0)], "A")
    north = road(2, [1, 3], [(0, 0), (0, 20)], "B")
    assert [(sign["x"], sign["z"]) for sign in build([east, north])] == [(3.3, 3.3)]
    # With the only convex corner built over, the corner behind the bend stays empty.
    assert build([east, north], [box(E + 2, N - 5, E + 5, N - 2)]) == []


@pytest.mark.parametrize(("gap", "posts"), [(0.02, 0), (0.06, 1)])
def test_post_keeps_its_radius_clear_of_other_roads(build, gap, posts):
    east = road(1, [1, 2], [(0, 0), (20, 0)], "A")
    north = road(2, [1, 3], [(0, 0), (0, 20)], "B")
    # An unconnected service road (3.5 m wide) heads away from the post at (3.3, 3.3).
    start = 3.3 + (1.75 + gap) / math.sqrt(2)
    nearby = road(3, [4, 5], [(start, start), (20, 20)], highway="service")
    assert len(build([east, north, nearby])) == posts


def test_link_roads_use_their_base_class(build):
    ramp = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], "A", highway="secondary_link")
    side = road(2, [2, 4], [(0, 0), (0, 20)], "B")
    assert build([ramp, side]) == [
        {
            "x": 3.3,
            "z": 3.85,
            "plates": [{"name": "B", "heading": 1.570796}, {"name": "A", "heading": 0.0}],
        }
    ]


def test_named_driveway_joins_the_junction(build):
    main = road(1, [1, 2, 3], [(-20, 0), (0, 0), (20, 0)], "A")
    drive = road(2, [2, 4], [(0, 0), (0, 20)], "Hofweg", highway="service", service="driveway")
    assert build([main, drive]) == [
        {
            "x": 2.1,
            "z": 3.3,
            "plates": [{"name": "Hofweg", "heading": 1.570796}, {"name": "A", "heading": 0.0}],
        }
    ]


def test_rejects_collinear_arms_and_unusable_ways(build):
    main = road(1, [1, 2, 3], [(0, 0), (0, 0), (20, 0)], "A")
    parallel = road(2, [2, 4], [(0, 0), (40, 0)], "B")
    lonely = road(3, [2], [(0, 0)], "C")
    mismatch = road(4, [2, 6], [(0, 0)], "D")
    walkway = road(5, [2, 7], [(0, 0), (0, 20)], highway="footway")
    return_leg = road(6, [2, 8], [(0, 0), (-20, 0)])
    assert build([main, parallel, lonely, mismatch, walkway, return_leg, {"type": "relation"}]) == [
        {
            "x": 0.0,
            "z": 3.3,
            "plates": [{"name": "A", "heading": 0.0}, {"name": "B", "heading": 0.0}],
        }
    ]
    assert build([main, parallel]) == []


def test_skips_very_acute_corner(build):
    east = road(1, [1, 2], [(0, 0), (50, 0)], "A")
    nearly_parallel = road(2, [1, 3], [(0, 0), (50, 1)], "B")
    assert build([east, nearly_parallel]) == []


def test_projects_overpass_coordinates(tmp_path):
    from rasterio.warp import transform

    from pipeline import CRS

    lon, lat = transform(CRS, "EPSG:4326", [E - 20, E, E + 20, E], [N, N, N, N - 20])
    west, centre, east, south = zip(lon, lat, strict=True)
    elements = [
        road(1, [1, 2, 3], [west, centre, east], "Turnerstraße"),
        road(2, [2, 4], [centre, south], "日本通り"),
    ]
    osm = tmp_path / "osm.json"
    osm.write_text(json.dumps({"elements": elements}, ensure_ascii=False), encoding="utf-8")
    assert signs.build_signs(osm, ()) == [
        {
            "x": 3.3,
            "z": 3.3,
            "plates": [
                {"name": "Turnerstraße", "heading": 0.0},
                {"name": "日本通り", "heading": 1.570796},
            ],
        }
    ]


def test_uses_the_corner_facing_arm_of_a_split_street(build):
    west = road(1, [1, 2], [(-20, 0), (0, 0)], "A")
    south = road(2, [2, 3], [(0, 0), (0, 20)], "A")
    east = road(3, [2, 4], [(0, 0), (20, 0)], "B")
    assert build([west, south, east]) == [
        {
            "x": 3.3,
            "z": 3.3,
            "plates": [{"name": "A", "heading": 1.570796}, {"name": "B", "heading": 0.0}],
        }
    ]


def test_plates_name_the_streets_bounding_the_corner(build):
    north = road(1, [2, 1], [(0, 0), (0, -20)], "B")
    south = road(2, [2, 3], [(0, 0), (0, 20)], "C")
    main = road(9, [4, 2, 5], [(-20, 0), (0, 0), (20, 0)], "A")
    assert build([north, south, main]) == [
        {
            "x": 3.3,
            "z": 3.3,
            "plates": [{"name": "C", "heading": 1.570796}, {"name": "A", "heading": 0.0}],
        }
    ]


def test_street_lines_keep_named_roads_near_the_slice(monkeypatch, tmp_path):
    monkeypatch.setattr(
        signs, "way_line", lambda points: LineString([(p["lon"], p["lat"]) for p in points])
    )
    elements = [
        road(3, [1, 2, 3], [(0, 0), (10.04, 0.05), (10.06, -20)], "O\u0308kostraße;B-Weg"),
        road(1, [4, 5], [(124.9, 0), (200, 0)], "Rand"),
        road(2, [6, 7], [(125.1, 0), (200, 0)], "Fern"),
        road(4, [8, 9], [(0, 0), (0, 5)]),
    ]
    osm = tmp_path / "osm.json"
    osm.write_text(json.dumps({"elements": elements}), encoding="utf-8")
    assert signs.street_lines(osm, radius=100) == [
        {"name": "Rand", "points": [[124.9, 0.0], [200.0, 0.0]]},
        {"name": "Ökostraße;B-Weg", "points": [[0.0, 0.0], [10.04, 0.05], [10.06, -20.0]]},
    ]


def test_encode_is_compact_utf8():
    data = signs.encode([{"x": 1.5, "plates": [{"name": "Weißdornweg"}]}], [])
    assert data == '{"signs":[{"x":1.5,"plates":[{"name":"Weißdornweg"}]}],"streets":[]}'.encode()
    with pytest.raises(ValueError, match="Out of range float values"):
        signs.encode([{"x": math.nan}], [])
