# SPDX-License-Identifier: GPL-3.0-or-later
import pytest
from shapely.geometry import LineString, Point, Polygon, box

from pipeline import roadwidth


@pytest.mark.parametrize(
    ("tags", "width"),
    [
        ({"highway": "primary", "width": "7.25"}, 7.25),
        ({"highway": "primary", "lanes": "4"}, 13),
        ({"highway": "primary", "width": "7", "lanes": "4"}, 7),
        ({"highway": "primary", "width": "wide", "lanes": "4"}, 13),
        ({"highway": "secondary_link", "lanes": "1"}, 3.25),
        ({"highway": "tertiary", "lanes": "3"}, 9),
        ({"highway": "residential", "lanes": "2"}, 5.4),
        ({"highway": "living_street", "lanes": "1"}, 2.7),
        ({"highway": "service", "service": "driveway", "lanes": "2"}, 6),
        ({"highway": "track", "lanes": "2"}, 3),
        ({"highway": "primary"}, 6.5),
        ({"highway": "secondary"}, 6.5),
        ({"highway": "tertiary"}, 6),
        ({"highway": "unclassified"}, 5.4),
        ({"highway": "residential"}, 5.4),
        ({"highway": "living_street"}, 4.5),
        ({"highway": "service"}, 3.5),
        ({"highway": "service", "service": "driveway"}, 3),
        ({"highway": "service", "service": "parking_aisle"}, 3.5),
        ({"highway": "track"}, 3),
        ({"highway": "pedestrian"}, 4),
        ({"highway": "pedestrian", "lanes": "2"}, 4),
        ({"highway": "motorway"}, 7),
        ({"highway": "motorway_link"}, 7),
        ({"highway": "trunk"}, 7),
        ({"highway": "motorway", "lanes": "3"}, 10.5),
        ({"highway": "trunk_link", "lanes": "1"}, 3.5),
    ],
)
def test_width_follows_tag_then_lanes_then_class(tags, width):
    assert roadwidth.carriageway_width(tags) == width


@pytest.mark.parametrize(
    ("tags", "width"),
    [
        ({"highway": "residential", "oneway": "yes"}, 2.7),
        ({"highway": "primary", "oneway": "-1"}, 3.25),
        ({"highway": "motorway", "oneway": "yes"}, 3.5),
        ({"highway": "service", "service": "driveway", "oneway": "yes"}, 3),
        ({"highway": "residential", "oneway": "yes", "lanes": "two"}, 2.7),
        ({"highway": "residential", "oneway": "yes", "lanes": "2"}, 5.4),
        ({"highway": "residential", "oneway": "yes", "width": "4"}, 4),
        ({"highway": "residential", "oneway": "no"}, 5.4),
        ({"highway": "residential", "oneway": "reversible"}, 5.4),
        ({"highway": "track", "oneway": "yes"}, 3),
        ({"highway": "pedestrian", "oneway": "yes"}, 4),
    ],
)
def test_one_way_road_without_lanes_has_one_lane(tags, width):
    assert roadwidth.carriageway_width(tags) == width


@pytest.mark.parametrize("value", ["0", "-3", "nan", "inf", ""])
def test_invalid_width_falls_through(value):
    assert roadwidth.carriageway_width({"highway": "residential", "width": value}) == 5.4


@pytest.mark.parametrize("value", ["0", "-1", "2.5", "two", "", "1;2"])
def test_invalid_lanes_fall_through(value):
    assert roadwidth.carriageway_width({"highway": "tertiary", "lanes": value}) == 6


def test_unknown_class_has_no_width():
    with pytest.raises(KeyError):
        roadwidth.carriageway_width({"highway": "footway"})


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({"area:highway": "primary"}, True),
        ({"area:highway": "residential"}, True),
        ({"area:highway": "secondary_link"}, True),
        ({"area:highway": "traffic_island"}, False),
        ({"area:highway": "footway"}, False),
        ({"area:highway": "pedestrian"}, False),
        ({"highway": "primary"}, False),
    ],
)
def test_carriageway_area_tags(tags, expected):
    assert roadwidth.is_carriageway_area(tags) is expected


def test_mapped_polygon_edge_wins_where_it_fits():
    road = LineString([(-50, 0), (50, 0)])
    # Mapped carriageway from z = -2 to z = 4.5: the far edge is 4.5 m from the centreline.
    lopsided = box(-10, -2, 10, 4.5)
    assert roadwidth.half_width(road, 5.4, [lopsided]) == 4.5
    narrow = box(-10, -2, 10, 2)
    assert roadwidth.half_width(road, 5.4, [narrow]) == 2
    assert roadwidth.half_width(road, 5.4, [narrow, lopsided]) == 4.5


def test_polygon_that_does_not_fit_is_ignored():
    road = LineString([(-50, 0), (50, 0)])
    elsewhere = box(-10, 10, 10, 15)
    touching = Polygon([(0, 0), (1, 1), (-1, 1)])
    # A junction square reaches 6 m from the centreline, more than one full width (5.4 m).
    junction = Polygon([(-3, -6), (3, -6), (3, 6), (-3, 6)])
    edge_of_fit = box(-10, -5.4, 10, 5.4)
    assert roadwidth.half_width(road, 5.4, []) == 2.7
    assert roadwidth.half_width(road, 5.4, [elsewhere, touching, junction]) == 2.7
    assert roadwidth.half_width(road, 5.4, [edge_of_fit]) == 5.4
    assert roadwidth.half_width(road, 3, [box(-1, -1.5, 1, 1.5)]) == 1.5


def test_polygon_edge_is_none_where_the_polygon_does_not_fit():
    road = LineString([(-50, 0), (50, 0)])
    assert roadwidth.polygon_edge(road, 5.4, box(-10, -2, 10, 4.5)) == 4.5
    assert roadwidth.polygon_edge(road, 5.4, box(-10, 10, 10, 15)) is None
    assert roadwidth.polygon_edge(road, 5.4, box(-3, -6, 3, 6)) is None


def test_polygons_near_keeps_those_within_2_m_of_the_point():
    inside = box(-10, -2, 10, 2)
    at_reach = box(12, -2, 20, 2)
    beyond = box(0, 2.01, 10, 5)
    near = roadwidth.polygons_near([inside, at_reach, beyond], Point(10, 0))
    assert near == [inside, at_reach]
    assert roadwidth.polygons_near([inside, at_reach, beyond], Point(0, 0)) == [inside]
