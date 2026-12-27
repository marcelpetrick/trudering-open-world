# SPDX-License-Identifier: GPL-3.0-or-later
"""The yards of the three schools (CR-09)."""

import json
import math
import struct
from pathlib import Path

import numpy as np
import pytest
from shapely.geometry import LineString, Point, Polygon, box

from pipeline import sports
from pipeline import yards as module
from pipeline.roads import decode
from pipeline.streetlife import encode
from pipeline.world_files import file_checks
from pipeline.yards import (
    FELDBERG,
    MARKGRAF,
    TURNER,
    YARDS,
    Area,
    Yard,
    houses,
    school_life,
    update_world,
    yard_files,
    yard_middles,
    yards,
)
from tests.pipeline.test_gates import mapped, node

COURT, SAND, SPRINT = 21, 22, 23


def square(west, north, east, south):
    return [(west, north), (east, north), (east, south), (west, south), (west, north)]


@pytest.fixture
def site(monkeypatch):
    """A made-up yard: a court with a sand pit in its corner, sprint lanes and a sand by hand."""
    yard = Yard(
        "yardTest",
        "yard-test.bin",
        areas=(
            Area("court", COURT),
            Area("sand", SAND),
            Area("track", SPRINT),
            Area("sand", ((60, 0), (70, 0), (70, 10))),
        ),
        courts=(sports.Frame(25, 15, 0, 40, 20),),
        sprints=(SPRINT,),
        goals=((5, 15, 0, 3),),
        hoops=((25, 5, 1.57),),
        play=((62, 3, 0.5, "frame"),),
        nets=(((0, 31), (50, 31)),),
    )
    monkeypatch.setattr(module, "YARDS", (yard,))
    return [
        mapped(COURT, square(0, 0, 50, 30), leisure="pitch"),
        mapped(SAND, square(45, 25, 55, 35), leisure="pitch"),
        mapped(SPRINT, square(0, 40, 50, 46), leisure="pitch"),
        mapped(30, [(-10, 50), (90, 50)], barrier="fence", fence_type="metal"),
        node(31, 20, 50),
        mapped(33, [(0, 49), (19, 49)], barrier="hedge"),
        mapped(32, [(0, 60), (50, 60)], highway="residential"),
    ]


def areas(data):
    found = {}
    for mesh in decode(data)[1]:
        found[mesh.material] = found.get(mesh.material, 0) + mesh.area()
    return found


def test_a_map_of_another_place_has_no_yards():
    assert yards([mapped(5, square(0, 0, 9, 9), leisure="pitch")], []) == []
    assert yard_files([]) == yard_files([sports.SportsGround()]) == {}
    assert yard_middles([]) == {}


def test_a_lost_way_stops_the_build(site):
    with pytest.raises(ValueError, match=r"has lost the ways \[22\].*pipeline/yards.py"):
        yards([item for item in site if item["id"] != SAND], [])


def test_the_file_holds_each_surface_once(site):
    # A house of 10 m by 10 m stands in the corner of the court.
    grounds = yards(site, [box(-5, -5, 5, 5), box(500, 500, 510, 510)])
    [(key, (filename, data))] = yard_files(grounds).items()
    assert (key, filename) == ("yardTest", "yard-test.bin")
    found = areas(data)
    # The sand lies on the court; the court ends 0.3 m before the house.
    assert found["sand"] == pytest.approx(100 + 50, rel=1e-2)
    assert found["court"] == pytest.approx(1500 - 25 - 5.3 * 5.3, rel=1e-2)
    assert found["track"] == pytest.approx(300, rel=1e-2)
    assert yard_middles(grounds) == {"yardTest": {"x": 35, "z": 23}}


def test_the_lines_are_those_of_a_handball_court_and_of_four_lanes(site):
    [ground] = yards(site, [])
    paint = ground.surfaces[-1]
    assert paint.material == "paint"
    assert paint.shape.covers(Point(25, 15))
    assert paint.shape.distance(Point(45 - 7, 15)) < 0.03
    across = LineString([(20, 39), (20, 47)]).intersection(paint.shape)
    lines = sorted(part.centroid.y for part in across.geoms)
    assert lines == pytest.approx([43 + 1.22 * lane for lane in (-2, -1, 0, 1, 2)], abs=0.01)
    # No line in a house.
    [ground] = yards(site, [box(20, 10, 30, 20)])
    assert ground.surfaces[-1].shape.distance(Point(25, 15)) == pytest.approx(5.3, abs=0.05)


def test_a_house_keeps_its_courtyard():
    outer, hole = [(0, 0), (9, 0), (9, 9), (0, 9)], [(3, 3), (3, 6), (6, 6), (6, 3)]
    rings = [outer, hole, [(x + 20, z) for x, z in outer]]
    data = struct.pack("<I", 3) + b"".join(
        struct.pack("<H", 4) + np.asarray(ring, "<f4").tobytes() for ring in rings
    )
    assert [house.area for house in houses(data)] == [81 - 9, 81]


def test_no_net_touches_a_shipped_fence():
    shipped = Path(__file__).resolve().parents[2] / "web/public/world/turnerschule/streetlife.json"
    fences = json.loads(shipped.read_text(encoding="utf-8"))["fences"]
    nets = [LineString(net) for yard in YARDS for net in yard.nets]
    # The world may hold the nets already.
    others = [line for fence in fences if (line := LineString(fence["p"])) not in nets]
    assert len(others) >= 105
    assert min(net.distance(line) for net in nets for line in others) > 0.1


def empty_life(**more):
    keys = ("fences", "hedges", "benches")
    return {key: [] for key in keys} | more


def test_the_records_of_a_yard_come_last_and_the_gates_open(site):
    old = {"goals": [[1, 2, 0, 5]], "fences": [{"p": [[0, 90], [9, 90]], "h": 2.0, "look": "mesh"}]}
    fence = {"p": [[-10, 50], [90, 50]], "h": 1.0}
    hedge = {"p": [[0, 49], [19, 49]], "h": 1.2}
    life = empty_life(fences=[fence], hedges=[hedge], bins=[[1, 1]])
    result = school_life(life, site, sports.SportsGround((), old), yards(site, []))
    assert result["goals"] == [[1, 2, 0, 5], [5, 15, 0, 3]]
    assert result["hoops"] == [[25, 5, 1.57]]
    assert result["play"] == [[62, 3, 0.5, "frame"]]
    assert result["bins"] == [[1, 1]]
    assert result["fences"] == [
        fence | {"look": "bars", "gates": [[30, 3.0, 1]]},
        *old["fences"],
        {"p": [[0, 31], [50, 31]], "h": 4.0, "look": "mesh"},
    ]
    # The hedge 1 m behind the gate ends beside it.
    assert result["hedges"] == [hedge | {"gates": [[18.75, 0.5, 0]]}]
    assert life["fences"] == [fence]


def test_the_yards_and_the_gates_can_be_built_alone_into_a_built_world(site, tmp_path):
    raw, world = tmp_path / "raw", tmp_path / "world"
    raw.mkdir()
    world.mkdir()
    (raw / "osm.json").write_text(json.dumps({"elements": site}), encoding="utf-8")
    fence = {"p": [[-10, 50], [90, 50]], "h": 1.0}
    rail = {"p": [[0, 80], [9, 80]], "h": 1.1, "look": "mesh", "rail": True}
    stale = {"p": [[0, 90], [9, 90]], "h": 4.0, "look": "mesh"}
    life = empty_life(fences=[fence, rail, stale], benches=[[1, 2], [3, 4, 0.5]], lamps=[[1, 2, 3]])
    (world / "life.json").write_bytes(encode(life))
    (world / "collision.bin").write_bytes(bytes(4))
    manifest = {"files": {"streetlife": "life.json", "collision": "collision.bin"}, "text": "für"}
    (world / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    report = update_world(raw, world)
    grounds = yards(site, [])
    kept = empty_life(fences=[fence, rail], benches=[[1, 2]], lamps=[[1, 2, 3]])
    files = {
        "life.json": encode(school_life(kept, site, sports.SportsGround(), grounds)),
        "yard-test.bin": yard_files(grounds)["yardTest"][1],
    }
    for name, data in files.items():
        assert (world / name).read_bytes() == data
    written = json.loads((world / "manifest.json").read_text(encoding="utf-8"))
    assert written == {
        "files": manifest["files"] | {"yardTest": "yard-test.bin"},
        "text": "für",
        "yards": {"yardTest": {"x": 35, "z": 23}},
        "fileChecks": file_checks(files.items()),
    }
    assert report.splitlines() == [
        "life.json: goals 1, floodlights 0, hoops 1, tables 0, play 1, gates 1",
        f"yard-test.bin: {len(files['yard-test.bin']):,} bytes",
    ]
    before = {path.name: path.read_bytes() for path in world.iterdir()}
    assert update_world(raw, world) == report
    assert {path.name: path.read_bytes() for path in world.iterdir()} == before


def facing(a, b):
    """How far (rad) the heading of a is from the way to b."""
    way = math.atan2(b[1] - a[1], b[0] - a[0])
    return abs(math.remainder(a[2] - way, 2 * math.pi))


@pytest.mark.parametrize(
    ("pairs", "gaps"),
    [
        (TURNER.goals, [(60, 65)]),
        (MARKGRAF.goals, [(39, 41)]),
        (FELDBERG.goals, [(80, 82)]),
        (MARKGRAF.hoops, [(26, 28), (28, 30), (24, 26)]),
        (sports.PITCHES[903087571].goals_at, [(29, 31)]),
    ],
)
def test_goals_and_hoops_face_each_other(pairs, gaps):
    """A swapped sign in a heading turns a goal away from its pitch."""
    twos = list(zip(pairs[::2], pairs[1::2], strict=True))
    assert len(twos) == len(gaps)
    for (a, b), (low, high) in zip(twos, gaps, strict=True):
        assert low < math.dist(a[:2], b[:2]) < high
        assert facing(a, b) < 0.15
        assert facing(b, a) < 0.15


def test_the_handball_goals_stand_on_the_lines_of_their_court():
    [court] = MARKGRAF.courts
    for x, z, heading, width in MARKGRAF.goals:
        assert width == 3
        assert abs(court.along(x, z)) == pytest.approx(20, abs=0.5)
        assert abs(math.sin(heading - court.heading)) < 0.01


def test_the_equipment_drawn_by_hand_stands_in_its_sand():
    sands = [
        Polygon(area.outline)
        for yard in YARDS
        for area in yard.areas
        if area.material == "sand" and not isinstance(area.outline, int)
    ]
    assert len(sands) == 6
    assert all(sand.is_valid for sand in sands)
    sites = [site for yard in (MARKGRAF, FELDBERG) for site in yard.play if "mat" not in site[3]]
    for x, z, _, kind in sites:
        assert any(sand.covers(Point(x, z)) for sand in sands), (x, z, kind)


def test_the_yards_hold_what_the_survey_lists():
    """24 goals and 11 hoops with those of the sports ground, 13 pieces to play on, 7 nets."""
    assert [len(yard.goals) for yard in YARDS] == [2, 2, 2]
    assert [len(yard.hoops) for yard in YARDS] == [0, 6, 0]
    assert [len(yard.play) for yard in YARDS] == [4, 4, 5]
    assert [len(yard.nets) for yard in YARDS] == [1, 2, 4]
    assert {site[3] for yard in YARDS for site in yard.play} == {
        "tower",
        "frame",
        "beam",
        "matBlue",
        "matWhite",
    }
    # Everything of a yard is near its school.
    for yard, middle in zip(YARDS, [(15, 52), (-1406, 388), (-2100, -500)], strict=True):
        spots = [*yard.goals, *yard.hoops, *yard.play, *(end for net in yard.nets for end in net)]
        assert max(math.dist(spot[:2], middle) for spot in spots) < 220
