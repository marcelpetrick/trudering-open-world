# SPDX-License-Identifier: GPL-3.0-or-later
from shapely import union_all
from shapely.geometry import Polygon, box

from pipeline.trees import TREE_RECORD, fit_trees


def pack(*records):
    return b"".join(TREE_RECORD.pack(*record) for record in records)


def test_trunks_move_to_the_nearest_clear_roadside_or_drop():
    median = box(-2, -0.75, 2, 0.75)
    road = box(-7, -3, 7, 3).difference(median)
    roadside = union_all([median, box(-7, 3, 7, 5), box(-7, -5, 7, -3)])
    records = pack((40, 15, 1234), (60, 32, 800), (50, 0, 900), (0, 0, 1600), (40, 40, 1400))
    kinds = bytes([1, 0, 1, 0, 1])

    packed, classes, counts = fit_trees(records, kinds, road, roadside)

    assert list(TREE_RECORD.iter_unpack(packed)) == [
        (40, 36, 1234),
        (60, 36, 800),
        (0, 0, 1600),
        (40, 40, 1400),
    ]
    assert classes == bytes([1, 0, 0, 1])
    assert counts == {"before": 3, "near": 3, "after": 0, "moved": 2, "dropped": 1}


def test_a_trunk_exactly_half_a_metre_from_the_road_with_no_roadside_drops_only_that_tree():
    road = box(-5, -2, 5, 2.5)
    records = pack((0, 30, 1300), (0, 31, 1800))

    assert fit_trees(records, b"\x00\x01", road, Polygon()) == (
        pack((0, 31, 1800)),
        b"\x01",
        {"before": 0, "near": 1, "after": 0, "moved": 0, "dropped": 1},
    )


def test_tree_relocation_checks_the_slice_and_includes_exactly_three_metres():
    road = box(990, -10, 1000, 10)
    roadside = union_all([box(984, -10, 990, 10), box(1000, -10, 1005, 10)])
    records = pack((9924, 0, 1000), (9925, 0, 2000), (9999, 0, 3000))

    assert fit_trees(records, b"\x01\x01\x00", road, roadside) == (
        pack((9894, 0, 1000)),
        b"\x01",
        {"before": 3, "near": 3, "after": 0, "moved": 1, "dropped": 2},
    )


def test_a_trunk_within_half_a_metre_of_the_road_moves_clear_of_it():
    road = box(-5, -2, 5, 2)
    roadside = box(-5, 2, 5, 6)
    # 0.4 m from the asphalt: the trunk circle does not touch it, but it stands too close.
    records = pack((0, 24, 1300), (0, 26, 1800))

    packed, classes, counts = fit_trees(records, b"\x02\x03", road, roadside)

    assert list(TREE_RECORD.iter_unpack(packed)) == [(0, 26, 1300), (0, 26, 1800)]
    assert classes == b"\x02\x03"
    assert counts == {"before": 0, "near": 1, "after": 0, "moved": 1, "dropped": 0}
