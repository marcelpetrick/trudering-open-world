# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-092. The forest grid: where fawns and wolves may stand."""

import gzip
import io
import json
import struct
import sys

import numpy as np
import pytest
from PIL import Image
from test_build import build_command, run_pipeline, way
from test_build import raw as raw  # noqa: PLC0414 - the fixture of the small world

import pipeline
from pipeline.shapes import gzip_bytes
from pipeline.wildlife import encode, forest_places, update_world, wildlife_products
from pipeline.world_files import file_checks

# The wood of the tests: x and z from 100 m to 300 m, so 50 x 50 cells.
WOOD = (100, 100, 300, 300)


def mask(*woods, holes=()):
    """landclass.png of the first circle: 2 in the woods, and the given class in each hole."""
    pixels = np.zeros((2200, 2200), np.uint8)
    for code, (west, north, east, south) in [*((2, wood) for wood in woods), *holes]:
        pixels[north + 1100 : south + 1100, west + 1100 : east + 1100] = code
    buffer = io.BytesIO()
    Image.fromarray(pixels).save(buffer, "PNG")
    return buffer.getvalue()


def outlines(*rings):
    return struct.pack("<I", len(rings)) + b"".join(
        struct.pack("<H", len(ring)) + np.asarray(ring, "<f4").tobytes() for ring in rings
    )


def world(landclass, rings=(), lanes=(), **life):
    return {
        "landclass": landclass,
        "collision": outlines(*rings),
        "roadgraph": json.dumps({"unit": 0.5, "lanes": [{"p": p} for p in lanes]}).encode(),
        "streetlife": json.dumps(life).encode(),
    }


def spots(files):
    """The middles of the places."""
    rows, columns = np.nonzero(forest_places(files))
    return {(int(-1098 + 4 * x), int(-1098 + 4 * z)) for x, z in zip(columns, rows, strict=True)}


@pytest.fixture(autouse=True)
def _one_circle(monkeypatch):
    monkeypatch.setattr(pipeline, "CIRCLES", (pipeline.START_CIRCLE,))


@pytest.fixture
def whole():
    return spots(world(mask(WOOD)))


def lost(whole, files):
    """What a thing in the wood takes away: the bounds of the places, and how many."""
    gone = whole - spots(files)
    xs, zs = zip(*gone, strict=True)
    return (min(xs), min(zs), max(xs), max(zs)), len(gone)


def test_the_places_keep_4_m_inside_the_wood(whole):
    # The cell from 100 m to 104 m has its middle at 102 m, 2 m from the edge.
    assert whole == {(x, z) for x in range(106, 295, 4) for z in range(106, 295, 4)}


@pytest.mark.parametrize("code", [0, 1, 3, 4])
def test_every_other_ground_within_4_m_takes_a_place(whole, code):
    # The middle of this square metre is 0.7 m from the middle of its own cell, 3.5 m from the two
    # cells in the south and in the east, and more than 4 m from all others.
    files = world(mask(WOOD, holes=[(code, (202, 202, 203, 203))]))
    assert whole - spots(files) == {(202, 202), (206, 202), (202, 206)}


def test_a_lane_keeps_12_m(whole):
    # The lane at x = 200 m, in units of 0.5 m. The middles beside it lie 2, 6, 10 and 14 m away.
    files = world(mask(WOOD), lanes=[[400, 0, 400, 800]])
    assert lost(whole, files) == ((190, 106, 210, 294), 6 * 48)


HOUSE = [(199, 199), (201, 199), (201, 201), (199, 201)]


@pytest.mark.parametrize(
    ("things", "bounds", "count"),
    [
        # The cells from 196 m to 204 m touch the house. The next ones begin 3 m away from it.
        ({"rings": [HOUSE]}, (198, 198, 202, 202), 4),
        # A fence along the border of two cells takes both, and one cell at each end.
        ({"fences": [{"p": [[200, 180], [200, 220]], "h": 1}]}, (198, 178, 202, 222), 24),
        # A slanted hedge takes also the cell at (202, 194), whose corner is 0.7 m from it.
        ({"hedges": [{"p": [[196, 193], [201, 198]], "h": 1}]}, (194, 190, 202, 198), 7),
        ({"benches": [[202, 202, 0.5]]}, (202, 202, 202, 202), 1),
        ({"busStops": [{"x": 200.5, "z": 202}]}, (198, 202, 202, 202), 2),
    ],
)
def test_houses_and_what_stands_in_the_wood_keep_1_m_from_the_whole_cell(
    whole, things, bounds, count
):
    assert lost(whole, world(mask(WOOD), **things)) == (bounds, count)


def test_the_node_numbers_of_the_lights_are_no_things_in_the_wood(whole):
    life = {"signalNodes": [200], "signalApproaches": [[200, 200, 0]]}
    assert spots(world(mask(WOOD), **life)) == whole


def test_the_rim_of_the_area_keeps_15_m():
    wood = {(x, z) for x in range(906, 1095, 4) for z in range(-94, 95, 4)}
    places = spots(world(mask((900, -100, 1100, 100))))
    assert places == {(x, z) for x, z in wood if x**2 + z**2 <= 985**2}


def test_a_wood_below_1_ha_has_no_places():
    # With the 4 m at the edge: 25 x 25 cells are 1 ha, 25 x 24 are less.
    assert len(spots(world(mask((100, 100, 208, 208))))) == 625
    assert spots(world(mask((100, 100, 208, 204)))) == set()
    # Two halves that touch only at a corner are two woods: nobody gets from one into the other.
    halves = mask((100, 100, 188, 188), (180, 180, 268, 268))
    assert spots(world(halves)) == set()


def test_the_file_holds_one_bit_for_each_cell_of_the_smallest_grid():
    places = np.zeros((550, 550), bool)
    places[[300, 300, 302], [310, 319, 311]] = True
    # 10 columns and 3 rows from (140, 100) on; the lowest bit is the first cell.
    assert encode(places) == struct.pack("<4sHHhhH", b"WLD1", 10, 3, 140, 100, 4) + bytes(
        [0b00000001, 0b00000010, 0b00100000, 0b00000000]
    )


def test_a_world_without_a_wood_has_no_file(tmp_path):
    names = {key: (f"{key}.bin", data) for key, data in world(mask((100, 100, 150, 150))).items()}
    assert wildlife_products(names) == {}
    (tmp_path / "manifest.json").write_text(
        json.dumps({"files": {key: name for key, (name, _) in names.items()}}), encoding="utf-8"
    )
    for name, data in names.values():
        (tmp_path / name).write_bytes(data)
    with pytest.raises(ValueError, match="no wood of at least 1 ha"):
        update_world(tmp_path)


def test_the_grid_can_be_built_alone_into_a_built_world(tmp_path):
    files = world(mask(WOOD))
    names = {"landclass": "landclass.png", "collision": "walls.bin.gz"} | {
        key: f"{key}.json" for key in ("roadgraph", "streetlife")
    }
    for key, name in names.items():
        packed = gzip_bytes(files[key]) if name.endswith(".gz") else files[key]
        (tmp_path / name).write_bytes(packed)
    old = {"a.json": {"bytes": 1, "sha256": "old"}}
    manifest = {"files": names, "text": "für", "fileChecks": old}
    (tmp_path / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    report = update_world(tmp_path)
    data = (tmp_path / "wildlife.bin.gz").read_bytes()
    assert gzip.decompress(data) == encode(forest_places(files))
    assert json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8")) == {
        "files": names | {"wildlife": "wildlife.bin.gz"},
        "text": "für",
        "fileChecks": old | file_checks([("wildlife.bin.gz", data)]),
    }
    assert report == f"wildlife.bin.gz: {len(data):,} bytes, 2,304 places (3.7 ha)"
    before = {path.name: path.read_bytes() for path in tmp_path.iterdir()}
    assert update_world(tmp_path) == report
    assert {path.name: path.read_bytes() for path in tmp_path.iterdir()} == before


def test_the_wildlife_command_makes_the_same_files_as_the_build(raw, tmp_path, monkeypatch, capsys):
    osm_path = raw / "osm.json"
    osm = json.loads(osm_path.read_text(encoding="utf-8"))
    ring = [(100, -300), (300, -300), (300, -100), (100, -100), (100, -300)]
    osm["elements"].append(way(ring, landuse="forest") | {"id": 77})
    osm_path.write_text(json.dumps(osm), encoding="utf-8")
    out = tmp_path / "world"
    monkeypatch.setattr(sys, "argv", build_command(raw, out))
    run_pipeline(monkeypatch)
    built = {path: path.read_bytes() for path in out.rglob("*") if path.is_file()}
    manifest = json.loads(built[out / "manifest.json"])
    assert manifest["files"]["wildlife"] == "wildlife.bin.gz"

    (out / "wildlife.bin.gz").unlink()
    del manifest["files"]["wildlife"], manifest["fileChecks"]["wildlife.bin.gz"]
    (out / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    capsys.readouterr()
    monkeypatch.setattr(sys, "argv", ["pipeline", "wildlife", "--out", str(out)])
    run_pipeline(monkeypatch)
    assert {path: path.read_bytes() for path in out.rglob("*") if path.is_file()} == built
    assert capsys.readouterr().out.startswith("wildlife.bin.gz: ")
