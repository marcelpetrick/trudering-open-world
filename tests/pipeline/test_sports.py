# SPDX-License-Identifier: GPL-3.0-or-later
"""The sports ground at the Feldbergschule (REQ-069)."""

import json
import math
import sys
from pathlib import Path

import numpy as np
import pytest
from shapely.geometry import LineString, Point, box

from pipeline import E, N, sports
from pipeline.__main__ import main
from pipeline.roads import decode
from pipeline.sports import Frame, Pitch, add_street_life, frame_of, pitch_lines, sports_file
from pipeline.streetlife import encode
from pipeline.world_files import file_check
from tests.pipeline.test_build import way

FOOTBALL = 1
COURT = 2
SMALL = 3
JUMP = 4
FENCE = 5


def ring(west, north, east, south):
    # The helper takes metres north, the game counts z to the south.
    return [(west, -north), (east, -north), (east, -south), (west, -south), (west, -north)]


@pytest.fixture
def site(monkeypatch):
    """A made-up sports ground: one item of each kind, all aligned with the axes."""
    monkeypatch.setattr(
        sports,
        "PITCHES",
        {
            FOOTBALL: Pitch("turf", "football", margin=1.5, goal=7.32, benches=True, fenced=True),
            COURT: Pitch("court", "handball", margin=0.3, goal=3, hoops=True),
            SMALL: Pitch(None, "none", 1, 2, goals_at=((151, 6, 0.1),), hoops_at=((160, 1, 1.5),)),
        },
    )
    monkeypatch.setattr(sports, "TRACK", 9)
    monkeypatch.setattr(sports, "FIELD", FOOTBALL)
    monkeypatch.setattr(sports, "JUMP", JUMP)
    monkeypatch.setattr(sports, "FENCES", (FENCE,))
    monkeypatch.setattr(sports, "MASTS", ((-40, 0),))
    monkeypatch.setattr(sports, "TABLES", ((200, 200, 0.5),))
    monkeypatch.setattr(sports, "FINISH", (20, 34))
    monkeypatch.setattr(sports, "APRON", (-60, 0))
    rounds = {
        "type": "relation",
        "id": 9,
        "tags": {"leisure": "track"},
        "members": [
            {"type": "way", "ref": 91, "role": role, "geometry": way(ring(*edge))["geometry"]}
            for role, edge in (("outer", (-75, -44, 75, 44)), ("inner", (-70, -39, 70, 39)))
        ],
    }
    return [
        way(ring(-50, -34, 50, 34), leisure="pitch") | {"id": FOOTBALL},
        way(ring(100, 0, 140, 20), leisure="pitch") | {"id": COURT},
        way(ring(150, 0, 170, 12), leisure="pitch") | {"id": SMALL},
        way(ring(55, -30, 60, 30), leisure="pitch") | {"id": JUMP},
        way([(-90, 60), (90, 60)], barrier="fence") | {"id": FENCE},
        way([(-52, -100), (-52, 100)], highway="footway") | {"id": 6},
        rounds,
    ]


def test_a_map_without_the_sports_ground_has_none():
    ground = sports.sports_ground([])
    assert ground.surfaces == ()
    assert sports_file(ground) is None
    life = {"fences": [], "benches": []}
    assert add_street_life(life, ground) == {
        "fences": [],
        "benches": [],
        "goals": [],
        "floodlights": [],
        "hoops": [],
        "tables": [],
        "play": [],
    }


def test_a_lost_pitch_stops_the_build(site):
    with pytest.raises(ValueError, match=r"has lost 1 of the sports ground.*pipeline/sports.py"):
        sports.sports_ground([item for item in site if item["id"] != COURT])


def test_the_frame_runs_along_the_long_side():
    frame = frame_of(box(-10, -45, 20, 45))
    assert (frame.x, frame.z) == pytest.approx((5, 0))
    assert (frame.length, frame.width) == pytest.approx((90, 30))
    assert abs(math.sin(frame.heading)) == pytest.approx(1)
    x, z = frame.at(45, 0)
    assert (x, abs(z)) == pytest.approx((5, 45))
    assert frame.along(x, z) == pytest.approx(45)


def test_a_football_pitch_has_the_lines_of_the_laws_of_the_game():
    lines = pitch_lines("football", 100, 64)
    drawn = [
        (50, 0),  # goal line
        (0, 31.95),  # touchline
        (0, 20),  # halfway line
        (9.1, 0),  # centre circle, 9.15 m
        (39, 0),  # penalty mark, 11 m
        (33.5, 10),  # penalty area, 16.5 m deep
        (40, 20.1),  # and 40.32 m wide
        (44.5, 5),  # goal area, 5.5 m deep
        (47, 9.1),  # and 18.32 m wide
        (29.91, 0),  # arc at the penalty area
        (-39, 0),
        (49.32, 31.32),  # corner arc, 1 m
    ]
    for u, v in drawn:
        assert lines.distance(Point(u, v)) < 0.07, (u, v)
    for u, v in [(5, 0), (20, 20), (36, 0), (47, 0), (33, 25), (45, 28)]:
        assert not lines.covers(Point(u, v)), (u, v)
    assert lines.bounds == pytest.approx((-50, -32, 50, 32))


def test_a_practice_pitch_has_its_outline_and_halfway_line():
    lines = pitch_lines("halves", 70, 50)
    assert lines.covers(Point(0, 3))
    assert lines.covers(Point(34.95, 3))
    assert not lines.intersects(Point(9.1, 0))


def test_a_handball_court_has_its_goal_areas():
    lines = pitch_lines("handball", 40, 20)
    # The goal area line is 6 m in front of the goal, the free-throw line is dashed at 9 m.
    assert lines.distance(Point(14, 0)) < 0.06
    assert lines.distance(Point(13, 0)) < 0.06  # 7 m mark
    dashes = lines.intersection(Point(20, 0).buffer(9 + 1.5 + 0.2) - Point(20, 0).buffer(8.8))
    assert len(getattr(dashes, "geoms", [dashes])) > 3


def test_no_lines_on_a_plain_pitch():
    assert pitch_lines("none", 20, 10).is_empty


def test_the_file_holds_each_surface_once(site):
    ground = sports.sports_ground(site)
    header, meshes, edges = decode(sports_file(ground))
    assert edges == []
    area = {}
    for mesh in meshes:
        area[mesh.material] = area.get(mesh.material, 0) + mesh.area()
    assert set(area) == {"turf", "track", "court", "sand", "paint"}
    assert area["turf"] == pytest.approx(100 * 68, rel=1e-3)
    # The ring, the paved end inside it, and the run-up of the long jump.
    ring_area = 150 * 88 - 140 * 78
    assert area["track"] == pytest.approx(ring_area + 20 * 78 + 5 * 44, rel=1e-3)
    assert area["sand"] == pytest.approx(2 * 8 * 5, rel=1e-2)
    assert header["materials"] == list(sports.MATERIALS)


def test_the_middle_of_the_ground_lies_between_its_surfaces(site):
    assert sports.sports_ground(site).middle() == {"x": 32, "z": 0}


def test_the_stripes_run_across_the_pitch(site):
    _, meshes, _ = decode(sports_file(sports.sports_ground(site)))
    for mesh in meshes:
        if mesh.material != "turf":
            continue
        along = mesh.across[:, 0] / 100
        assert np.abs(along) == pytest.approx(np.abs(mesh.xz()[:, 0]), abs=0.02)
        assert (mesh.across[:, 1] == 0).all()


def test_the_track_has_lanes_and_a_finish_line(site):
    ground = sports.sports_ground(site)
    paint = ground.surfaces[-1].shape
    assert ground.surfaces[-1].material == "paint"
    # The lanes are 1.22 m wide, counted from the inner edge.
    for lane in range(5):
        assert paint.distance(Point(0, 39 + 1.22 * lane)) < 0.05
    assert not paint.intersects(Point(0, 39.6))
    assert paint.covers(Point(20, 39.6))


def test_goals_stand_on_the_goal_lines_and_open_to_the_pitch(site):
    life = sports.sports_ground(site).life
    big = [goal for goal in life["goals"] if goal[3] == 7.32]
    assert sorted(goal[0] for goal in big) == pytest.approx([-48.5, 48.5])
    for x, z, heading, _ in big:
        assert z == pytest.approx(0, abs=0.01)
        assert math.cos(heading) == pytest.approx(-math.copysign(1, x))
    assert len([goal for goal in life["goals"] if goal[3] == 3]) == 2


def test_hoops_masts_tables_and_benches(site):
    life = sports.sports_ground(site).life
    assert len(life["hoops"]) == 5
    # What the photo shows stands where the table says it.
    assert life["hoops"][-1] == [160, 1, 1.5]
    assert life["goals"][-1] == [151, 6, 0.1, 2]
    court = [hoop for hoop in life["hoops"] if hoop[0] < 141]
    for x, z, heading in court:
        # Each stands beside a long side and faces the court.
        ahead = Point(x + 2 * math.cos(heading), z + 2 * math.sin(heading))
        assert box(100, 0, 140, 20).contains(ahead)
        assert not box(100, 0, 140, 20).contains(Point(x, z))
    assert life["floodlights"] == [[-40, 0, 0.0]]
    assert life["tables"] == [[200, 200, 0.5]]
    assert len(life["benches"]) == 2
    for x, z, heading in life["benches"]:
        assert abs(z) > 32.5
        assert math.sin(heading) == pytest.approx(-math.copysign(1, z))
        assert abs(x) < 10


def test_the_fence_has_gates_and_is_high_behind_the_goals(site):
    ground = sports.sports_ground(site)
    fences = ground.life["fences"]
    assert {item["look"] for item in fences} == {"mesh"}
    assert {item["h"] for item in fences} == {2.0, 4.0}
    for item in fences:
        for x, _ in item["p"]:
            if item["h"] == 4:
                assert abs(x) > 50
    lines = [LineString(item["p"]) for item in fences]
    # A gate in the middle of each long side is open.
    for z in (-38, 38):
        assert min(line.distance(Point(0, z)) for line in lines) == pytest.approx(2, abs=0.3)
    # A mapped path keeps an open gate where it crosses.
    path = LineString([(-52, -100), (-52, 100)])
    assert all(line.distance(path) > 1.4 for line in lines)


def test_the_mapped_fence_becomes_a_high_mesh_fence_with_a_gate(site):
    ground = sports.sports_ground(site)
    others = {"p": [[500, 0], [510, 0]], "h": 1.0}
    life = {
        "fences": [{"p": [[-90, -60], [90, -60]], "h": 1.0}, others],
        "benches": [[1, 2]],
        "bins": [[3, 4]],
    }
    result = add_street_life(life, ground)
    assert result["fences"][-1] != others
    assert result["fences"][0] == others
    mapped = [item for item in result["fences"] if item["p"][0][1] == pytest.approx(-60, abs=0.01)]
    assert [item["look"] for item in mapped] == ["mesh"] * len(mapped)
    assert sum(LineString(item["p"]).length for item in mapped) == pytest.approx(176, abs=0.1)
    assert result["benches"][0] == [1, 2]
    assert len(result["benches"]) == 3
    assert result["bins"] == [[3, 4]]
    assert len(result["goals"]) == 5
    # The input stays as it is.
    assert life["benches"] == [[1, 2]]


def test_a_frame_turns_with_its_heading():
    frame = Frame(10, 20, math.pi / 2, 50, 30)
    assert frame.at(5, 0) == pytest.approx((10, 25))
    assert frame.at(0, 5) == pytest.approx((5, 20))
    placed = frame.place(box(0, 0, 4, 1))
    assert placed.bounds == pytest.approx((9, 20, 10, 24))


def small_pitch():
    """A pitch of 40 m by 20 m in the middle of the map, for the tests of the game."""
    frame = Frame(0, 0, 0, 40, 20)
    outline = box(-20, -10, 20, 10)
    lines = frame.place(pitch_lines("halves", 38, 18))
    surfaces = (sports.Surface("turf", outline, frame), sports.Surface("paint", lines))
    return sports_file(sports.SportsGround(surfaces))


def test_the_fixture_of_the_game_tests_matches_the_encoder():
    fixture = Path(__file__).resolve().parents[1] / "fixtures" / "sports_pitch.bin"
    assert fixture.read_bytes() == small_pitch()


def test_the_furniture_can_be_built_alone_into_a_built_world(site, tmp_path, monkeypatch, capsys):
    """REQ-069: a moved mast needs no new build of the whole world."""
    raw, world = tmp_path / "raw", tmp_path / "world"
    raw.mkdir()
    world.mkdir()
    (raw / "osm.json").write_text(json.dumps({"elements": site}), encoding="utf-8")
    empty = {"fences": [], "hedges": [], "benches": [[1, 2]]}
    before = add_street_life(empty, sports.sports_ground(site))
    path = world / "streetlife.json"
    path.write_bytes(encode(before))
    (world / "other.json").write_text("Grüße", encoding="utf-8")
    (world / "collision.bin").write_bytes(bytes(4))
    files = {"streetlife": "streetlife.json", "collision": "collision.bin"}
    manifest = {"files": files, "text": "für"}
    (world / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    arguments = ["pipeline", "sports", "--raw", str(raw), "--out", str(world)]
    monkeypatch.setattr(sys, "argv", arguments)

    main()
    assert path.read_bytes() == encode(before)

    monkeypatch.setattr(sports, "MASTS", ((-40, 3),))
    main()
    [mast] = json.loads(path.read_bytes())["floodlights"]
    assert mast[:2] == [-40, 3]
    assert path.read_bytes() == encode(before | {"floodlights": [mast]})
    # The game refuses a file whose size is not the one in the manifest.
    checks = {"streetlife.json": file_check("streetlife.json", path.read_bytes())}
    written = json.loads((world / "manifest.json").read_text(encoding="utf-8"))
    assert written == manifest | {"fileChecks": checks}
    assert (world / "other.json").read_text(encoding="utf-8") == "Grüße"
    assert capsys.readouterr().out.splitlines()[-1] == (
        "streetlife.json: goals 5, floodlights 1, hoops 5, tables 1, play 0, gates 0"
    )


def test_the_goals_and_the_hoop_west_of_the_school_stand_as_on_the_photo():
    """CR-09, DOP40 of 2024-08-24: the hoop stands at the long side in the north."""
    small, court = sports.PITCHES[903087571], sports.PITCHES[799417941]
    assert small.goals_at == ((-2139.5, -608.5, 1.94), (-2150.3, -581.0, -1.2))
    assert small.goal == 3
    assert court.hoops_at == ((-2133.6, -620.5, 1.93),)


def test_the_ids_are_those_of_the_feldbergschule():
    assert {101068341, 101068343, 187633249, 101068333, 101068335, 101068337} <= set(sports.PITCHES)
    assert {187633247, 187633250, 545220811, 903087571} <= set(sports.PITCHES)
    assert (sports.TRACK, sports.JUMP) == (2525810, 187633248)
    assert E == 700606
    assert N == 5332274
