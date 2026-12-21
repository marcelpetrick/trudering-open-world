# SPDX-License-Identifier: GPL-3.0-or-later
"""Acceptance checks on the shipped world data (REQ-002, REQ-004)."""

import json
import struct
from pathlib import Path

import numpy as np
import pytest

WORLD = Path(__file__).resolve().parents[2] / "web/public/world/turnerschule"
# The survey data of 2026-12-14.
SURVEYED_BUILDINGS = 7343
SURVEYED_TREES = 12062
TREE_FIELDS = np.dtype([("x", "<i2"), ("z", "<i2"), ("height", "<u2")])


@pytest.fixture(scope="module")
def manifest():
    return json.loads((WORLD / "manifest.json").read_text(encoding="utf-8"))


def rings(data):
    """The rings of collision.bin: a count, then per ring a point count and x, z pairs."""
    [count] = struct.unpack_from("<I", data)
    offset, found = 4, []
    for _ in range(count):
        [size] = struct.unpack_from("<H", data, offset)
        found.append(np.frombuffer(data, "<f4", size * 2, offset + 2).reshape(-1, 2))
        offset += 2 + size * 8
    assert offset == len(data)
    return found


def test_every_surveyed_building_of_the_circle_is_shipped(manifest):
    assert (manifest["origin"]["e"], manifest["origin"]["n"]) == (700606, 5332274)
    assert manifest["radius"] == 1000
    assert manifest["counts"]["buildings"] == SURVEYED_BUILDINGS
    footprints = rings((WORLD / manifest["files"]["collision"]).read_bytes())
    assert len(footprints) >= SURVEYED_BUILDINGS
    centres = np.array([ring.mean(axis=0) for ring in footprints])
    assert np.hypot(*centres.T).max() <= 1050


def test_the_surveyed_trees_are_shipped_with_believable_heights(manifest):
    trees = np.fromfile(WORLD / manifest["files"]["trees"], dtype=TREE_FIELDS)
    classes = (WORLD / manifest["files"]["treeClasses"]).read_bytes()
    assert len(trees) == len(classes) == manifest["counts"]["trees"]
    # REQ-037 may drop a few trees that stand on a road and have no free verge within 3 m.
    assert SURVEYED_TREES * 0.99 <= len(trees) <= SURVEYED_TREES
    assert np.hypot(trees["x"] / 10, trees["z"] / 10).max() <= 1000.1
    heights = trees["height"] / 100
    assert heights.min() >= 5
    assert heights.max() <= 45
    assert 12 <= np.median(heights) <= 15


def test_every_listed_file_exists(manifest):
    listed = [*manifest["files"].values(), *manifest["groundTiles"]["files"]]
    assert [name for name in listed if not (WORLD / name).is_file()] == []


def test_house_finishes_and_door_sizes_in_the_shipped_slice(manifest):
    import gzip

    with gzip.open(WORLD / manifest["files"]["buildingAppearance"], "rt", encoding="utf-8") as file:
        facades = json.load(file)["facades"]
    assert len(facades) == SURVEYED_BUILDINGS
    assert {row[0] for row in facades.values()} == {
        "plaster",
        "brick",
        "clinker",
        "wood",
        "concrete",
    }
    assert len({row[1] for row in facades.values()}) >= 8
    for garage in (False, True):
        dimensions = {tuple(row[6][2:]) for row in facades.values() if row[6] and row[5] == garage}
        assert dimensions == {(2.5 if garage else 1.0, 2.1)}
