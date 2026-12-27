# SPDX-License-Identifier: GPL-3.0-or-later
"""The forest grid: where fawns and wolves may stand (REQ-092).

Usage: python -m pipeline wildlife --out WORLD
It reads the shipped files of WORLD, writes WORLD/wildlife.bin.gz and lists that file in
WORLD/manifest.json. No other file changes. The full build makes the same bytes.

The file has one bit for each cell of 4 m x 4 m. A bit is set when a whole animal may stand
anywhere in the cell. So an animal that stays in such cells never meets a street, a house, a fence
or a hedge.
Trunks are not in the grid: trees can fall, so the game asks for them itself.
"""

import io
import json
import math
import struct
from collections.abc import Iterable, Iterator, Mapping
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray
from PIL import Image
from shapely import STRtree, box, points
from shapely.geometry import LineString, Point
from shapely.geometry.base import BaseGeometry

from . import area_bounds, circles
from .order import WITHOUT_PLACE, places
from .shapes import gzip_bytes
from .shops import lane_lines
from .world_files import MANIFEST, manifest_bytes, renew_checks, unpacked
from .yards import houses

FILENAME = "wildlife.bin.gz"
# The shipped files that the places must fit, by their key in the manifest.
SOURCES = ("landclass", "collision", "roadgraph", "streetlife")
# The magic word, the columns, the rows, the north-west corner (m) and the edge of a cell (m).
HEADER = "<4sHHhhH"
MAGIC = b"WLD1"
# Metres. The mask of the land classes has one pixel for each square metre.
CELL = 4
FOREST = 2
# All ground this near to the middle of a cell is forest. That holds the whole cell.
WOOD_REACH = 4
# From the middle of a lane to the middle of a cell.
LANE_GAP = 12
# From the whole cell to houses, fences, hedges and everything else that stands in the streets:
# half an animal, and some room.
THING_GAP = 1
# From the middle of a cell to the rim of the game, where the player stops.
RIM_GAP = 15
# A smaller piece of wood has no animals: 1 ha.
MIN_CELLS = 10_000 // CELL**2


def deep_wood(landclass: bytes) -> NDArray[np.bool_]:
    """The cells with nothing but forest within WOOD_REACH of their middle."""
    wood = np.asarray(Image.open(io.BytesIO(landclass))) == FOREST
    rows, columns = (size // CELL for size in wood.shape)
    deep = np.ones((rows, columns), bool)
    padded = np.pad(wood, WOOD_REACH)
    middle = WOOD_REACH + CELL // 2
    steps = range(-WOOD_REACH, WOOD_REACH)
    for dz, dx in ((dz, dx) for dz in steps for dx in steps):
        if math.hypot(dz + 0.5, dx + 0.5) <= WOOD_REACH:
            pixels = padded[middle + dz :: CELL, middle + dx :: CELL]
            deep &= pixels[:rows, :columns]
    return deep


def things(files: Mapping[str, bytes]) -> Iterator[BaseGeometry]:
    """The houses, and all that streetlife.json lists: a place is a point, a fence a line."""
    yield from houses(files["collision"])
    for key, items in json.loads(files["streetlife"]).items():
        if key in WITHOUT_PLACE:
            continue
        for spots in (list(places(item)) for item in items):
            yield LineString(spots) if len(spots) > 1 else Point(spots[0])


def near(cells: Any, others: Iterable[BaseGeometry], distance: float) -> Any:
    """The numbers of the cells that are at most this far from one of the others."""
    asked = np.array(list(others), dtype=object)
    return STRtree(cells).query(asked, predicate="dwithin", distance=distance)[1]


def forest_places(files: Mapping[str, bytes]) -> NDArray[np.bool_]:
    """The rows and columns of the cells, from the north-west corner of the map on.

    `files` holds the unpacked bytes of SOURCES.
    """
    found = deep_wood(files["landclass"])
    west, north, _, _ = area_bounds()
    rows, columns = np.nonzero(found)
    x, z = west + CELL * (columns + 0.5), north + CELL * (rows + 0.5)
    good = np.logical_or.reduce(
        [np.hypot(x - cx, z - cz) <= r - RIM_GAP for cx, cz, r in circles()]
    )
    whole = box(x - CELL / 2, z - CELL / 2, x + CELL / 2, z + CELL / 2)
    good[near(whole, things(files), THING_GAP)] = False
    good[near(points(x, z), lane_lines(json.loads(files["roadgraph"])), LANE_GAP)] = False
    found[rows, columns] = good
    return large_pieces(found)


def large_pieces(cells: NDArray[np.bool_]) -> NDArray[np.bool_]:
    """The pieces with at least MIN_CELLS cells. Cells that touch only at a corner are apart."""
    pending = {(int(row), int(column)) for row, column in np.argwhere(cells)}
    large = np.zeros_like(cells)
    while pending:
        piece = [pending.pop()]
        for row, column in piece:
            beside = {(row - 1, column), (row + 1, column), (row, column - 1), (row, column + 1)}
            piece += beside & pending
            pending -= beside
        if len(piece) >= MIN_CELLS:
            large[tuple(np.transpose(piece))] = True
    return large


def encode(cells: NDArray[np.bool_]) -> bytes:
    """The header and the bits of the smallest grid that holds all places, row by row.

    The lowest bit of the first byte is the north-west cell.
    """
    rows, columns = np.nonzero(cells)
    top, left = int(rows.min()), int(columns.min())
    grid = cells[top : rows.max() + 1, left : columns.max() + 1]
    west, north, _, _ = area_bounds()
    height, width = grid.shape
    header = struct.pack(HEADER, MAGIC, width, height, west + CELL * left, north + CELL * top, CELL)
    return header + np.packbits(grid, bitorder="little").tobytes()


def wildlife_products(products: Mapping[str, tuple[str, bytes]]) -> dict[str, tuple[str, bytes]]:
    """The file by its key in the manifest; nothing for a world without a wood.

    `products` holds the name and the bytes of each of SOURCES.
    """
    cells = forest_places({key: unpacked(*products[key]) for key in SOURCES})
    return {"wildlife": (FILENAME, gzip_bytes(encode(cells)))} if cells.any() else {}


def update_world(world: Path) -> str:
    """Write the grid into a built world, list it in the manifest and return the report."""
    path = world / MANIFEST
    manifest = json.loads(path.read_text(encoding="utf-8"))
    names = {key: manifest["files"][key] for key in SOURCES}
    products = {key: (name, (world / name).read_bytes()) for key, name in names.items()}
    new = wildlife_products(products)
    if not new:
        raise ValueError("The world has no wood of at least 1 ha. Check landclass.png.")
    filename, data = new["wildlife"]
    (world / filename).write_bytes(data)
    manifest["files"]["wildlife"] = filename
    renew_checks(manifest, world, filename)
    path.write_bytes(manifest_bytes(manifest))
    bits = np.frombuffer(unpacked(filename, data), np.uint8, offset=struct.calcsize(HEADER))
    count = int(np.bitwise_count(bits).sum())
    return f"{filename}: {len(data):,} bytes, {count:,} places ({count * CELL**2 / 10_000:.1f} ha)"
