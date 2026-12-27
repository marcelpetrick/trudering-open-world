# SPDX-License-Identifier: GPL-3.0-or-later
"""Acceptance checks on the shipped forest grid (REQ-092, CR-21.2).

The rules are checked again from the shipped map with other means than pipeline/wildlife.py, so a
mistake there shows here.
"""

import gzip
import json
import math
import shutil
import struct
from collections import deque
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from shapely import LineString, Point, Polygon, STRtree, box

from pipeline.wildlife import SOURCES, update_world

# The cells of each piece of forest.
PIECES = [1246, 1456, 1467, 1788, 2045, 2245, 2607, 3164, 3816, 12466, 21610]
WORLD = Path(__file__).resolve().parents[2] / "web/public/world/turnerschule"


@pytest.fixture(scope="module")
def manifest():
    return json.loads((WORLD / "manifest.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def cells():
    """The north-west corners of all places: the bits read one after the other."""
    data = gzip.decompress((WORLD / "wildlife.bin.gz").read_bytes())
    magic, columns, rows, west, north, size = struct.unpack_from("<4sHHhhH", data)
    assert (magic, columns, rows, west, north, size) == (b"WLD1", 522, 319, -2120, 124, 4)
    bits = data[14:]
    assert len(bits) == math.ceil(columns * rows / 8)
    found = [
        (west + 4 * (index % columns), north + 4 * (index // columns))
        for index in range(columns * rows)
        if bits[index // 8] >> index % 8 & 1
    ]
    return np.array(found)


@pytest.fixture(scope="module")
def squares(cells):
    x, z = cells.T
    return box(x, z, x + 4, z + 4)


def gap(squares, others):
    """The least distance between a cell and one of the others (m)."""
    _, distance = STRtree(np.array(others, dtype=object)).query_nearest(
        squares, return_distance=True, all_matches=False
    )
    return distance.min()


def test_the_places_are_86_ha_in_large_pieces(manifest, cells):
    assert manifest["files"]["wildlife"] == "wildlife.bin.gz"
    assert len(cells) == 53_910
    pending = {(int(x), int(z)) for x, z in cells}
    pieces = []
    while pending:
        queue, size = deque([pending.pop()]), 0
        while queue:
            x, z = queue.popleft()
            size += 1
            for spot in ((x - 4, z), (x + 4, z), (x, z - 4), (x, z + 4)):
                if spot in pending:
                    pending.remove(spot)
                    queue.append(spot)
        pieces.append(size)
    assert sorted(pieces) == PIECES


def test_every_place_is_forest_ground_and_so_is_all_around_it(manifest, cells):
    mask = np.asarray(Image.open(WORLD / "landclass.png"))
    left, top = manifest["bounds"]["xMin"], manifest["bounds"]["zMin"]
    for x, z in cells:
        column, row = x - left, z - top
        assert (mask[row : row + 4, column : column + 4] == 2).all()
        # 3.5 m from the middle in the four directions.
        around = [(row + 2, column - 2), (row + 2, column + 5), (row - 2, column + 2)]
        assert all(mask[spot] == 2 for spot in [*around, (row + 5, column + 2)])


def test_no_place_is_near_a_street(cells):
    graph = json.loads((WORLD / "roadgraph.json").read_text(encoding="utf-8"))
    unit = graph["unit"]
    lanes = [LineString(np.reshape(lane["p"], (-1, 2)) * unit) for lane in graph["lanes"]]
    middles = np.array([Point(x + 2, z + 2) for x, z in cells], dtype=object)
    assert 12 < gap(middles, lanes) < 12.5


def test_no_place_touches_a_house_a_fence_or_a_hedge(squares):
    data = gzip.decompress((WORLD / "collision.bin.gz").read_bytes())
    houses, offset = [], 4
    while offset < len(data):
        [size] = struct.unpack_from("<H", data, offset)
        houses.append(Polygon(np.frombuffer(data, "<f4", size * 2, offset + 2).reshape(-1, 2)))
        offset += 2 + size * 8
    assert gap(squares, houses) > 1
    life = json.loads((WORLD / "streetlife.json").read_text(encoding="utf-8"))
    for kind in ("fences", "hedges"):
        assert gap(squares, [LineString(item["p"]) for item in life[kind]]) > 1
    seats = [Point(item[:2]) for kind in ("benches", "bins", "tables") for item in life[kind]]
    assert gap(squares, seats) > 1


def test_every_place_is_inside_the_rim_of_the_game(manifest, cells):
    circles = np.array(manifest["area"]["circles"])
    offsets = cells[:, None, :] + 2 - circles[None, :, :2]
    depth = (circles[None, :, 2] - np.linalg.norm(offsets, axis=-1)).max(axis=1)
    assert 15 <= depth.min() < 16


def test_the_shipped_grid_belongs_to_the_shipped_map(manifest, tmp_path):
    for name in ("manifest.json", *(manifest["files"][key] for key in SOURCES)):
        shutil.copy(WORLD / name, tmp_path / name)
    update_world(tmp_path)
    for name in ("manifest.json", "wildlife.bin.gz"):
        assert (tmp_path / name).read_bytes() == (WORLD / name).read_bytes()
