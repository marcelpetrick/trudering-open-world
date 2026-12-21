# SPDX-License-Identifier: GPL-3.0-or-later
"""Parking sides and the road width they take (REQ-018, A-45)."""

import pytest

from pipeline import parking, roadgraph

RESIDENTIAL = {"highway": "residential"}


@pytest.mark.parametrize(
    ("width", "two_way", "sides"),
    [
        (5.9, True, {}),
        (6.0, True, {"right": "kerb"}),
        (7.9, True, {"right": "kerb"}),
        (8.0, True, {"right": "kerb", "left": "kerb"}),
        (4.0, False, {}),
        (4.1, False, {"right": "kerb"}),
        (6.1, False, {"right": "kerb", "left": "kerb"}),
    ],
)
def test_inferred_kerb_parking_leaves_room_for_traffic(width, two_way, sides):
    assert parking.parking_sides(RESIDENTIAL, width, two_way=two_way) == sides


def test_a_mapped_side_wins_when_only_one_side_fits():
    tags = {**RESIDENTIAL, "parking:left": "lane"}
    assert parking.parking_sides(tags, 6.5, two_way=True) == {"left": "kerb"}
    legacy = {"highway": "tertiary", "parking:lane:both": "parallel"}
    assert parking.parking_sides(legacy, 6.5, two_way=True) == {"right": "kerb"}


def test_bays_lie_beside_the_road_and_take_no_width():
    tags = {"highway": "tertiary", "parking:both": "street_side"}
    assert parking.parking_sides(tags, 5.0, two_way=True) == {"right": "bay", "left": "bay"}
    assert parking.parking_strips(tags, 5.0, two_way=True) == (0.0, 0.0)


@pytest.mark.parametrize(
    "tags",
    [
        {**RESIDENTIAL, "parking:both": "no"},
        {**RESIDENTIAL, "parking:right:restriction": "no_stopping", "parking:left": "no"},
        {**RESIDENTIAL, "area": "yes"},
        {"highway": "primary"},
    ],
)
def test_bans_areas_and_other_classes_have_no_parking(tags):
    assert parking.parking_sides(tags, 9.0, two_way=True) == {}


def test_parking_strips_follow_the_kept_sides():
    assert parking.parking_strips(RESIDENTIAL, 6.0, two_way=True) == (2.0, 0.0)
    assert parking.parking_strips(RESIDENTIAL, 8.0, two_way=True) == (2.0, 2.0)
    assert parking.parking_strips(RESIDENTIAL, 3.0, two_way=True) == (0.0, 0.0)


@pytest.mark.parametrize(
    ("width", "both", "strips", "offset"),
    [
        (6.0, True, (0.0, 0.0), 1.5),
        # Parking on the right: lanes share the 4 m left, the right lane sits on the centreline.
        (6.0, True, (2.0, 0.0), 0.0),
        # Seen from the other direction, the parked row is on its left.
        (6.0, True, (0.0, 2.0), 2.0),
        (8.0, True, (2.0, 2.0), 1.0),
        (4.1, False, (2.0, 0.0), -1.0),
    ],
)
def test_lanes_move_into_the_width_parked_cars_leave(width, both, strips, offset):
    assert roadgraph.lane_offset(RESIDENTIAL, width, both, strips) == pytest.approx(offset)


@pytest.mark.parametrize(
    ("width", "two_way"), [(6.0, True), (8.0, True), (4.1, False), (6.1, False)]
)
def test_a_parked_car_at_the_kerb_clears_every_moving_lane(width, two_way):
    """Car centre 1.01 m inside the kerb; each lane centre must be 1.95 m or more away."""
    right, left = parking.parking_strips(RESIDENTIAL, width, two_way=two_way)
    forward = roadgraph.lane_offset(RESIDENTIAL, width, two_way, (right, left))
    lanes = [forward]
    if two_way:
        lanes.append(-roadgraph.lane_offset(RESIDENTIAL, width, two_way, (left, right)))
    cars = [width / 2 - 1.01] * bool(right) + [-(width / 2 - 1.01)] * bool(left)
    assert cars
    assert all(abs(car - lane) >= 1.95 for car in cars for lane in lanes)
