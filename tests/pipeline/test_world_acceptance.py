# SPDX-License-Identifier: GPL-3.0-or-later
"""Acceptance checks on the shipped world data (REQ-002, REQ-004, REQ-049)."""

import json
import struct
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from shapely import Polygon

from pipeline.roads import decode
from pipeline.trees import TREE_FIELDS

WORLD = Path(__file__).resolve().parents[2] / "web/public/world/turnerschule"
# The survey data of 2026-12-14.
SURVEYED_BUILDINGS = (7343, 6147)
SURVEYED_TREES = 12062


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


def distance_from_centres(manifest, points):
    circles = np.array(manifest["area"]["circles"])
    offsets = np.asarray(points).reshape(-1, 2)[:, None, :] - circles[None, :, :2]
    return np.linalg.norm(offsets, axis=-1)


def check_positions(manifest, points):
    distances = distance_from_centres(manifest, points)
    assert distances.min(axis=1).max(initial=0) <= 1050
    return tuple((distances <= 1000.1).sum(axis=0))


def count_only_in_second(manifest, points):
    """Points in the Markgrafenschule circle and outside the Turnerschule circle.

    The circles overlap, so a module that still clips to the first circle keeps some points of
    the second. Only these points show that the second circle was built.
    """
    check_positions(manifest, points)
    first, second = (distance_from_centres(manifest, points) <= 1000.1).T
    return int((second & ~first).sum())


def test_every_surveyed_building_of_the_area_is_shipped(manifest):
    assert (manifest["origin"]["e"], manifest["origin"]["n"]) == (700606, 5332274)
    assert manifest["radius"] == 1000
    footprints = rings((WORLD / manifest["files"]["collision"]).read_bytes())
    assert len(footprints) == manifest["counts"]["buildings"] == 12_537
    centres = [Polygon(ring).centroid.coords[0] for ring in footprints]
    assert check_positions(manifest, centres) == SURVEYED_BUILDINGS
    check_positions(manifest, np.concatenate(footprints))


def test_the_surveyed_trees_are_shipped_with_believable_heights(manifest):
    trees = np.fromfile(WORLD / manifest["files"]["trees"], dtype=TREE_FIELDS)
    classes = (WORLD / manifest["files"]["treeClasses"]).read_bytes()
    assert len(trees) == len(classes) == manifest["counts"]["trees"]
    xy = np.column_stack((trees["x"], trees["z"])) / 10
    first, second = check_positions(manifest, xy)
    # REQ-037 may drop a few trees that stand on a road and have no free verge within 3 m.
    assert SURVEYED_TREES * 0.99 <= first <= SURVEYED_TREES
    assert 15_800 <= second <= 16_200
    assert (distance_from_centres(manifest, xy).min(axis=1) <= 1000.1).all()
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
    assert len(facades) == manifest["counts"]["buildings"]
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


def test_shipped_area_manifest_and_rectangular_products(manifest):
    assert manifest["area"] == {"circles": [[0, 0, 1000], [-1456, 474, 1000]]}
    assert manifest["bounds"] == {"xMin": -2556, "zMin": -1100, "xMax": 1100, "zMax": 1574}
    assert manifest["terrain"] == {
        "width": 1829,
        "height": 1338,
        "step": 2,
        "xMin": -2556,
        "zMin": -1100,
        "heightUnit": 0.01,
    }
    assert (WORLD / "terrain.bin").stat().st_size == 1829 * 1338 * 2

    assert (manifest["extent"], manifest["radius"]) == (1100, 1000)
    detail = manifest["groundTiles"]
    assert (detail["xMin"], detail["zMin"], detail["size"], detail["px"]) == (
        -2556,
        -1100,
        512,
        1280,
    )
    assert detail["files"] == [f"ground/{x}_{z}.webp" for z in range(6) for x in range(8)]
    with Image.open(WORLD / manifest["files"]["ground"]) as overview:
        assert overview.size == (4096, 2996)
    with Image.open(WORLD / manifest["files"]["landclass"]) as mask:
        assert mask.size == (3656, 2674)
        z, x = np.nonzero(np.asarray(mask))
        check_positions(manifest, np.column_stack((x - 2555.5, z - 1099.5)))
    assert (
        sum(path.stat().st_size for path in WORLD.parent.rglob("*") if path.is_file()) < 50_000_000
    )


def test_shipped_roads_paths_and_signs_cover_both_circles(manifest):
    _, meshes, edges = decode((WORLD / manifest["files"]["roads"]).read_bytes())
    first, second = check_positions(manifest, np.concatenate([mesh.xz() for mesh in meshes]))
    assert first >= 80_000
    assert second >= 60_000
    check_positions(
        manifest,
        np.concatenate(
            [positions / 100 + edge.tile for edge in edges for positions, _, _ in edge.runs]
        ),
    )
    graph = json.loads((WORLD / manifest["files"]["roadgraph"]).read_text(encoding="utf-8"))
    lanes = np.concatenate([np.reshape(lane["p"], (-1, 2)) for lane in graph["lanes"]])
    # Today (2026-12-21) only in the second circle: 8,885 lane points, 212 nodes, 3,897 walk
    # points and 112 signs.
    for positions, minimum in (
        (lanes, 8_000),
        (graph["nodes"]["xz"], 190),
        (graph["walk"]["xz"], 3_500),
    ):
        points = np.asarray(positions) * graph["unit"]
        assert check_positions(manifest, points)[0] >= 100
        assert count_only_in_second(manifest, points) >= minimum
    signs = json.loads((WORLD / manifest["files"]["signs"]).read_text(encoding="utf-8"))
    points = [[sign["x"], sign["z"]] for sign in signs["signs"]]
    assert check_positions(manifest, points)[0] >= 100
    assert count_only_in_second(manifest, points) >= 100
    check_positions(manifest, [point for street in signs["streets"] for point in street["points"]])


# Minimum count only in the second circle, about 90 % of the count on 2026-12-21 (in brackets).
SECOND_CIRCLE_LIFE = {
    "manholes": 550,  # 616
    "lamps": 800,  # 898
    "signs": 110,  # 127
    "bollards": 25,  # 28
    "bins": 30,  # 35
    "benches": 60,  # 67
    "bikeStands": 28,  # 32
    "postBoxes": 7,  # 8
    "parkedCars": 23,  # 26
    "markings": 2_000,  # 2,232 points
    "hedges": 230,  # 255 points
    "fences": 43,  # 48 points
    "signals": 46,  # 52
    "busStops": 27,  # 30
}


def street_life_points(life, key):
    if key in ("markings", "hedges", "fences"):
        return [point for item in life[key] for point in item["p"]]
    if key in ("signals", "busStops", "speedTraps"):
        return [[item["x"], item["z"]] for item in life[key]]
    return [item[:2] for item in life[key]]


def test_shipped_street_life_covers_both_circles(manifest):
    life = json.loads((WORLD / manifest["files"]["streetlife"]).read_text(encoding="utf-8"))
    assert check_positions(manifest, street_life_points(life, "lamps"))[0] >= 1000
    found = {
        key: count_only_in_second(manifest, street_life_points(life, key))
        for key in [*SECOND_CIRCLE_LIFE, "speedTraps"]
    }
    short = {key: found[key] for key, minimum in SECOND_CIRCLE_LIFE.items() if found[key] < minimum}
    assert short == {}
    # The speed traps stand on Turnerstraße and the main roads near the spawn: first circle only.
    assert found["speedTraps"] == 0
    check_positions(manifest, [item["camera"] for item in life["speedTraps"]])
