# SPDX-License-Identifier: GPL-3.0-or-later
"""The open gates in the mapped fences and hedges (CR-09)."""

import json

import pytest
from shapely import union_all
from shapely.geometry import LineString
from shapely.ops import substring

from pipeline.gates import fence_look, layer_of, mapped_ways, trim_hedges, with_gates
from tests.pipeline.test_build import way

FENCE = 10


def mapped(identifier, points, **tags):
    """A way by its places in the game: x to the east, z to the south."""
    return way([(x, -z) for x, z in points], **tags) | {"id": identifier}


def node(identifier, x, z, **tags):
    [place] = way([(x, -z)])["geometry"]
    return {"type": "node", "id": identifier, "tags": {"barrier": "gate"} | tags} | place


def record(*points, h=1.0, **more):
    return {"p": [list(point) for point in points], "h": h} | more


STREET = mapped(1, [(-100, 20), (100, 20)], highway="residential")
LINE = [(0, 0), (40, 0)]


def gates_of(*elements, points=LINE, kind="fence", **tags):
    """The gates of one mapped line with a street in the south."""
    line = mapped(FENCE, points, barrier=kind, **tags)
    [result] = with_gates([record(*points)], kind, [STREET, line, *elements])
    return result.get("gates")


def test_a_fence_without_a_gate_stays_closed():
    assert gates_of() is None


def test_a_gate_opens_the_line_with_leaves_away_from_the_street():
    assert gates_of(node(2, 15, 0)) == [[15, 3.0, 1]]
    # The same line in the other direction: its left is now the side of the street.
    assert gates_of(node(2, 15, 0), points=LINE[::-1]) == [[25, 3.0, -1]]


def test_without_a_street_the_leaves_stand_on_the_left():
    line = mapped(FENCE, LINE, barrier="fence")
    [result] = with_gates([record(*LINE)], "fence", [line, node(2, 15, 0)])
    assert result["gates"] == [[15, 3.0, 1]]


@pytest.mark.parametrize("kind", ["gate", "lift_gate", "entrance"])
def test_every_kind_of_gate_opens(kind):
    assert gates_of(node(2, 15, 0, barrier=kind)) == [[15, 3.0, 1]]


def test_a_bollard_opens_nothing():
    assert gates_of(node(2, 15, 0, barrier="bollard")) is None


@pytest.mark.parametrize(
    ("tags", "width"),
    [
        ({"width": "4"}, 4),
        ({"width": "4", "maxwidth:physical": "2.2"}, 2.2),
        ({"width": "about 2 m"}, 3),
    ],
)
def test_the_mapped_width_counts(tags, width):
    assert gates_of(node(2, 15, 0, **tags)) == [[15, width, 1]]


def test_a_locked_gate_stays_closed_also_for_its_way():
    path = mapped(3, [(15, -9), (15, 9)], highway="footway")
    assert gates_of(node(2, 15, 0, locked="yes"), path) is None
    assert gates_of(node(2, 15, 0, locked="no"), path) == [[15, 3.0, 1]]


def test_only_a_gate_within_half_a_metre_stands_in_the_line():
    assert gates_of(node(2, 15, 0.49)) == [[15, 3.0, 1]]
    assert gates_of(node(2, 15, 0.51)) is None
    # The gap of the map beyond the end of a line: nothing more opens.
    assert gates_of(node(2, 41.5, 0)) is None


def test_a_way_without_a_gate_opens_the_line_without_a_leaf():
    path = mapped(3, [(15, -9), (15, 9)], highway="footway")
    assert gates_of(path) == [[15, 3.0, 0]]
    # The gate 1.9 m beside the way is the one of the way.
    assert gates_of(path, node(2, 16.9, 0)) == [[16.9, 3.0, 1]]
    assert gates_of(path, node(2, 17.1, 0)) == [[15, 3.0, 0], [17.1, 3.0, 1]]


def test_two_parts_of_a_way_that_meet_on_the_line_open_it_once():
    parts = [mapped(3, [(15, -9), (15, 0)], highway="path")]
    assert gates_of(*parts) == [[15, 3.0, 0]]
    parts.append(mapped(4, [(15, 0), (15, 9)], highway="path"))
    assert gates_of(*parts) == [[15, 3.0, 0]]
    # The end of a way counts to the centimetre.
    assert gates_of(mapped(3, [(15, -9), (15, -0.01)], highway="path")) == [[15, 3.0, 0]]
    assert gates_of(mapped(3, [(15, -9), (15, -0.1)], highway="path")) is None


def test_a_way_that_crosses_twice_opens_the_line_twice():
    bend = mapped(3, [(5, -9), (5, 5), (30, 5), (30, -9)], highway="path")
    assert gates_of(bend) == [[5, 3.0, 0], [30, 3.0, 0]]


@pytest.mark.parametrize("tags", [{"layer": "-1"}, {"tunnel": "yes"}, {"bridge": "yes"}])
def test_a_way_below_or_above_the_line_does_not_cross_it(tags):
    assert gates_of(mapped(3, [(15, -9), (15, 9)], highway="steps", **tags)) is None


def test_the_level_of_a_way():
    assert layer_of({}) == layer_of({"tunnel": "no"}) == "0"
    assert layer_of({"bridge": "yes", "layer": "2"}) == "2"


def test_a_way_on_the_bridge_crosses_a_fence_on_the_bridge():
    path = mapped(3, [(15, -9), (15, 9)], highway="path", layer="1")
    assert gates_of(path, layer="1") == [[15, 3.0, 0]]


def test_a_gate_at_a_corner_keeps_its_place_along_the_line():
    corner = [(0, 0), (20, 0), (20, -20)]
    assert gates_of(node(2, 20, 0), points=corner) == [[20, 3.0, 1]]


def test_two_fences_at_one_gate_both_open_and_the_first_gets_the_leaves():
    first, second = [(0, 0), (20, 0)], [(20, 0), (40, 0)]
    elements = [
        STREET,
        mapped(10, first, barrier="fence"),
        mapped(11, second, barrier="fence"),
        node(2, 20, 0),
    ]
    result = with_gates([record(*first), record(*second)], "fence", elements)
    assert [item["gates"] for item in result] == [[[20, 3.0, 1]], [[0, 3.0, 0]]]


def test_a_gate_at_the_first_point_of_a_ring_opens_both_ends():
    ring = [(0, 0), (20, 0), (20, -10), (0, -10), (0, 0)]
    start, end = gates_of(node(2, 0, 0), points=ring)
    assert start == [0, 3.0, 1]
    assert end == [60, 3.0, 0]
    # 1 m before the first point: 0.5 m opens behind it.
    assert gates_of(node(2, 0, -1), points=ring) == [[-1, 3.0, 0], [59, 3.0, 1]]
    assert gates_of(node(2, 0, -5), points=ring) == [[55, 3.0, 1]]


def test_a_hedge_opens_without_leaves_and_without_a_look():
    assert gates_of(node(2, 15, 0), kind="hedge", fence_type="wood") == [[15, 3.0, 0]]
    line = mapped(FENCE, LINE, barrier="hedge", fence_type="wood")
    assert with_gates([record(*LINE)], "hedge", [line]) == [record(*LINE)]


@pytest.mark.parametrize(
    ("kind", "look"),
    [
        ("wire", "mesh"),
        ("chain_link", "mesh"),
        ("paling", "pickets"),
        ("wood", "pickets"),
        ("slatted", "boards"),
        ("metal", "bars"),
        ("railing", "bars"),
        ("bars", "bars"),
        ("electric", None),
    ],
)
def test_the_type_of_the_fence_gives_its_look(kind, look):
    assert fence_look({"fence_type": kind}) == look
    line = mapped(FENCE, LINE, barrier="fence", fence_type=kind)
    [result] = with_gates([record(*LINE)], "fence", [line])
    assert result.get("look") == look


def test_a_record_lies_on_the_mapped_way_with_the_lowest_number():
    part = [(5, 0.01), (15, 0)]
    twice = [mapped(number, LINE, barrier="fence") for number in (12, 11)]
    hedge = mapped(9, LINE, barrier="hedge")
    records = [record(*part), record((5, 0), (15, 0.05))]
    found = mapped_ways(records, "fence", [*twice, hedge])
    assert [item and item["id"] for item in found] == [11, None]
    assert mapped_ways(records[:1], "fence", twice, skip=(11, 12)) == [None]


def test_other_records_stay_as_they_are():
    line = mapped(FENCE, LINE, barrier="fence")
    rail = record((0, 5), (40, 5), look="mesh", rail=True)
    own = record(*LINE, h=4.0, look="mesh")
    elements = [line, node(2, 15, 5), node(3, 15, 0)]
    assert with_gates([rail, own], "fence", elements, skip=(FENCE,)) == [rail, own]


def standing(item):
    """What stands of a record beside its gates."""
    line = LineString(item["p"])
    gaps = [
        substring(line, max(0, along - width / 2), min(line.length, along + width / 2))
        for along, width, _ in item.get("gates", [])
    ]
    return line - union_all(gaps).buffer(1e-6)


def test_hedges_behind_an_open_gate_end_beside_it():
    """The gate of 3 m at x = 15 has two hedges 0.9 m behind the fence, 1.8 m apart."""
    fence = record(*LINE, gates=[[15, 3.0, 1]])
    hedges = [
        record((0, -0.9), (14.1, -0.9), h=1.7),
        record((15.9, -0.9), (40, -0.9), h=1.7),
        record((15.9, -2.1), (40, -2.1), h=1.7),
    ]
    left, right, far = trim_hedges(hedges, [record((0, 9), (9, 9)), fence])
    # The records keep their points, their order and so their number and their look.
    assert [item["p"] for item in (left, right, far)] == [item["p"] for item in hedges]
    assert standing(left).bounds == pytest.approx((0, -0.9, 13.5, -0.9), abs=0.01)
    assert standing(right).bounds == pytest.approx((16.5, -0.9, 40, -0.9), abs=0.01)
    assert all(side == 0 for item in (left, right) for *_, side in item["gates"])
    # Farther than 2 m from the fence, and beside a closed fence, a hedge stays.
    assert far == hedges[2]
    assert trim_hedges(hedges, [record(*LINE)]) == hedges
    assert "gates" not in hedges[0]


def test_a_hedge_across_the_way_through_a_gate_opens_as_wide_as_the_gate():
    fence = record(*LINE, gates=[[15, 2.0, 1]])
    hedge = record((0, 1), (40, 1), gates=[[30, 3.0, 0]])
    assert trim_hedges([hedge], [fence])[0]["gates"] == [[15, 2.0, 0], [30, 3.0, 0]]
    # Two fences at one gate open the hedge once.
    halves = [
        record((0, 0), (15, 0), gates=[[15, 2.0, 1]]),
        record((15, 0), (40, 0), gates=[[0, 2.0, 0]]),
    ]
    assert trim_hedges([record((0, 1), (40, 1))], halves)[0]["gates"] == [[15, 2.0, 0]]


def test_a_hedge_that_is_a_ring_opens_across_its_first_point():
    fence = record(*LINE, gates=[[15, 2.0, 1]])
    ring = [(15, -1), (20, -1), (20, -6), (10, -6), (10, -1), (15, -1)]
    [hedge] = trim_hedges([record(*ring)], [fence])
    assert hedge["gates"] == [[0.5, 1.0, 0], [29.5, 1.0, 0]]
    # A second run adds nothing.
    assert trim_hedges([hedge], [fence]) == [hedge]


def test_a_second_run_gives_the_same_and_the_input_stays():
    line = mapped(FENCE, LINE, barrier="fence", fence_type="metal")
    before = [record(*LINE)]
    once = with_gates(before, "fence", [STREET, line, node(2, 15, 0)])
    assert before == [record(*LINE)]
    assert once == [record(*LINE, look="bars", gates=[[15, 3.0, 1]])]
    assert json.dumps(with_gates(once, "fence", [STREET, line, node(2, 15, 0)])) == json.dumps(once)
    # A gate and a type that the map has lost go away.
    bare = mapped(FENCE, LINE, barrier="fence")
    assert with_gates(once, "fence", [STREET, bare]) == before
