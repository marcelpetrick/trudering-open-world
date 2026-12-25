# SPDX-License-Identifier: GPL-3.0-or-later
"""Acceptance checks on the shipped world data (REQ-002, REQ-004, REQ-049, REQ-067, REQ-069)."""

import gzip
import json
import struct
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from shapely import LineString, Polygon

from pipeline.rasters import unpack_terrain
from pipeline.roads import POSITION_SCALE, Ground, SurfaceHeight, decode
from pipeline.trees import TREE_FIELDS
from pipeline.world_files import MANIFEST, file_checks, unpacked

WORLD = Path(__file__).resolve().parents[2] / "web/public/world/turnerschule"
# The survey data of 2026-12-14.
SURVEYED_BUILDINGS = (7343, 6147, 7549)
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


def check_positions(manifest, points, reach=1050):
    distances = distance_from_centres(manifest, points)
    assert distances.min(axis=1).max(initial=0) <= reach
    return tuple((distances <= 1000.1).sum(axis=0))


def only_in(manifest, points, circle):
    """Points in one circle and outside the circles before it.

    The circles overlap, so a module that still clips to the first circles keeps some points of
    the next one. Only these points show that the circle was built.
    """
    check_positions(manifest, points)
    inside = distance_from_centres(manifest, points) <= 1000.1
    return int((inside[:, circle] & ~inside[:, :circle].any(axis=1)).sum())


def shipped(manifest, key):
    name = manifest["files"][key]
    return unpacked(name, (WORLD / name).read_bytes())


def test_every_surveyed_building_of_the_area_is_shipped(manifest):
    assert (manifest["origin"]["e"], manifest["origin"]["n"]) == (700606, 5332274)
    assert manifest["radius"] == 1000
    footprints = rings(shipped(manifest, "collision"))
    assert len(footprints) == manifest["counts"]["buildings"] == 17_493
    centres = [Polygon(ring).centroid.coords[0] for ring in footprints]
    assert check_positions(manifest, centres) == SURVEYED_BUILDINGS
    # Two long houses at the north edge of the third circle reach 1,089 m and 1,115 m from its
    # middle: a house belongs to the area when its centroid lies inside.
    check_positions(manifest, np.concatenate(footprints), reach=1116)
    reaches = [distance_from_centres(manifest, ring).min(axis=1).max() for ring in footprints]
    assert sum(reach > 1050 for reach in reaches) == 2


def test_schmuckerweg_crosses_the_railway_on_its_bridge(manifest):
    """REQ-067: level from end to end, a railing on both sides, and nothing in the way."""
    size = manifest["terrain"]
    grid = unpack_terrain(shipped(manifest, "terrain"), size["width"], size["height"])
    ground = Ground(grid, size["xMin"], size["zMin"], size["step"])
    # The middle of the street, from bank to bank.
    middle = LineString([(-1722.79, -1221.88), (-1700.71, -1290.89)])
    along = np.arange(0, middle.length)
    points = np.array([middle.interpolate(way).coords[0] for way in along])
    heights = ground.heights(points[:, 0], points[:, 1])
    assert (heights.min(), heights.max()) == (
        pytest.approx(13.32, abs=0.01),
        pytest.approx(13.37, abs=0.01),
    )
    # The railway runs more than 7 m lower, 20 m to the west.
    railway = np.array([middle.offset_curve(20).interpolate(way).coords[0] for way in along])
    assert ground.heights(railway[:, 0], railway[:, 1]).min() < 6
    # The carriageway is drawn without a gap, 6 m wide or more. The street bends at both banks.
    on_deck = along[4:-4]
    _, meshes, _ = decode(shipped(manifest, "roads"))
    asphalt = SurfaceHeight([mesh for mesh in meshes if mesh.material == "asphalt"], ground)
    for side in (-3, 0, 3):
        lane = middle.offset_curve(side) if side else middle
        lifts = [
            (asphalt.height(x, z) or 0) - ground.heights([x], [z])[0]
            for x, z in (lane.interpolate(way).coords[0] for way in on_deck)
        ]
        assert lifts == pytest.approx([0.03] * len(on_deck), abs=0.002)
    # No house, and no fence but the railings beside the sidewalks.
    street = middle.buffer(5.1, cap_style="flat")
    footprints = rings(shipped(manifest, "collision"))
    assert not any(Polygon(ring).intersects(street) for ring in footprints)
    fences = json.loads(shipped(manifest, "streetlife"))["fences"]
    lines = [LineString(fence["p"]) for fence in fences if fence.get("rail")]
    assert [line.distance(middle) for line in lines] == pytest.approx([5.43, 5.43], abs=0.02)
    assert not any(LineString(fence["p"]).intersects(street) for fence in fences)


def test_the_surveyed_trees_are_shipped_with_believable_heights(manifest):
    trees = np.fromfile(WORLD / manifest["files"]["trees"], dtype=TREE_FIELDS)
    classes = (WORLD / manifest["files"]["treeClasses"]).read_bytes()
    assert len(trees) == len(classes) == manifest["counts"]["trees"]
    xy = np.column_stack((trees["x"], trees["z"])) / 10
    first, second, third = check_positions(manifest, xy)
    # REQ-037 may drop a few trees that stand on a road and have no free verge within 3 m.
    assert SURVEYED_TREES * 0.99 <= first <= SURVEYED_TREES
    assert 15_800 <= second <= 16_200
    assert 7_350 <= third <= 7_600
    assert (distance_from_centres(manifest, xy).min(axis=1) <= 1000.1).all()
    heights = trees["height"] / 100
    assert heights.min() >= 5
    assert heights.max() <= 45
    assert 12 <= np.median(heights) <= 15


def test_the_manifest_lists_every_file_with_its_size_and_hash(manifest):
    """REQ-073: no file that nobody reads. REQ-080: a wrong size or hash shows."""
    listed = [*manifest["files"].values(), *manifest["groundTiles"]["files"]]
    files = {
        path.relative_to(WORLD).as_posix(): path.read_bytes()
        for path in WORLD.rglob("*")
        if path.is_file() and path.name != MANIFEST
    }
    assert sorted(files) == sorted(listed)
    assert manifest["fileChecks"] == file_checks(files.items())


def test_house_finishes_and_door_sizes_in_the_shipped_slice(manifest):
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
        # The wide one is the entrance of the Feldbergschule (REQ-069).
        assert dimensions == ({(2.5, 2.1)} if garage else {(1.0, 2.1), (2.4, 2.1)})


def test_shipped_area_manifest_and_rectangular_products(manifest):
    assert manifest["area"] == {"circles": [[0, 0, 1000], [-1456, 474, 1000], [-2039, -563, 1000]]}
    assert manifest["bounds"] == {"xMin": -3324, "zMin": -1868, "xMax": 1100, "zMax": 1574}
    assert manifest["terrain"] == {
        "width": 2213,
        "height": 1722,
        "step": 2,
        "xMin": -3324,
        "zMin": -1868,
        "heightUnit": 0.01,
    }
    # In centimetres. The lowest ground lies outside the first circles, which set the zero height.
    grid = unpack_terrain(shipped(manifest, "terrain"), 2213, 1722)
    assert (grid.min(), grid.max()) == (-172, 2427)

    assert (manifest["extent"], manifest["radius"]) == (1100, 1000)
    detail = manifest["groundTiles"]
    assert (detail["xMin"], detail["zMin"], detail["size"], detail["px"]) == (
        -3580,
        -2124,
        512,
        1280,
    )
    # The rectangle of the first two circles, and the ground around the third one (REQ-069).
    columns = [range(2, 4), range(1, 5), range(10), range(10), range(1, 10), *[range(2, 10)] * 3]
    assert detail["files"] == [f"ground/{x}_{z}.webp" for z, row in enumerate(columns) for x in row]
    shipped_tiles = {f"ground/{path.name}" for path in (WORLD / "ground").iterdir()}
    assert shipped_tiles == set(detail["files"])
    with Image.open(WORLD / manifest["files"]["ground"]) as overview:
        assert overview.size == (4096, 3187)
    with Image.open(WORLD / manifest["files"]["landclass"]) as mask:
        assert mask.size == (4424, 3442)
        z, x = np.nonzero(np.asarray(mask))
        check_positions(manifest, np.column_stack((x - 3323.5, z - 1867.5)))
    assert (
        sum(path.stat().st_size for path in WORLD.parent.rglob("*") if path.is_file()) < 50_000_000
    )


def test_shipped_roads_paths_and_signs_cover_every_circle(manifest):
    _, meshes, edges = decode(shipped(manifest, "roads"))
    first, second, third = check_positions(manifest, np.concatenate([mesh.xz() for mesh in meshes]))
    assert first >= 80_000
    assert second >= 60_000
    assert third >= 60_000
    check_positions(
        manifest,
        np.concatenate(
            [positions / 100 + edge.tile for edge in edges for positions, _, _ in edge.runs]
        ),
    )
    graph = json.loads((WORLD / manifest["files"]["roadgraph"]).read_text(encoding="utf-8"))
    lanes = np.concatenate([np.reshape(lane["p"], (-1, 2)) for lane in graph["lanes"]])
    # Today (2026-12-24) only in the second circle: 8,771 lane points, 195 nodes, 3,862 walk
    # points and 113 signs; only in the third: 11,841, 384, 3,617 and 151.
    for positions, second, third in (
        (lanes, 8_000, 10_600),
        (graph["nodes"]["xz"], 190, 345),
        (graph["walk"]["xz"], 3_500, 3_250),
    ):
        points = np.asarray(positions) * graph["unit"]
        assert check_positions(manifest, points)[0] >= 100
        assert only_in(manifest, points, 1) >= second
        assert only_in(manifest, points, 2) >= third
    signs = json.loads((WORLD / manifest["files"]["signs"]).read_text(encoding="utf-8"))
    points = [[sign["x"], sign["z"]] for sign in signs["signs"]]
    assert check_positions(manifest, points)[0] >= 100
    assert only_in(manifest, points, 1) >= 100
    assert only_in(manifest, points, 2) >= 135
    check_positions(manifest, [point for street in signs["streets"] for point in street["points"]])


# Minimum counts only in the second and only in the third circle, about 90 % of the counts on
# 2026-12-24 (in brackets).
CIRCLE_LIFE = {
    "manholes": (550, 605),  # 616, 674
    "lamps": (800, 900),  # 898, 1,002
    "signs": (110, 120),  # 126, 134
    "bollards": (25, 24),  # 28, 27
    "bins": (30, 33),  # 35, 37
    "benches": (60, 93),  # 67, 104
    "bikeStands": (28, 28),  # 32, 32
    "postBoxes": (7, 3),  # 8, 4
    "parkedCars": (23, 34),  # 26, 38
    "markings": (1_980, 3_400),  # 2,207, 3,803 points
    "hedges": (225, 265),  # 252, 297 points
    "fences": (43, 127),  # 48, 142 points
    "signals": (46, 184),  # 52, 205
    "busStops": (27, 27),  # 30, 31
    # The sports ground and the school yard; two goals stand near the edge of the second circle.
    "goals": (2, 16),
    "floodlights": (0, 8),
    "hoops": (0, 5),
    "tables": (0, 3),
}


def street_life_points(life, key):
    if key in ("markings", "hedges", "fences"):
        return [point for item in life[key] for point in item["p"]]
    if key in ("signals", "busStops", "speedTraps"):
        return [[item["x"], item["z"]] for item in life[key]]
    return [item[:2] for item in life[key]]


def test_shipped_street_life_covers_every_circle(manifest):
    life = json.loads((WORLD / manifest["files"]["streetlife"]).read_text(encoding="utf-8"))
    assert check_positions(manifest, street_life_points(life, "lamps"))[0] >= 1000
    for circle in (1, 2):
        found = {
            key: only_in(manifest, street_life_points(life, key), circle)
            for key in [*CIRCLE_LIFE, "speedTraps"]
        }
        short = {
            key: found[key]
            for key, minimum in CIRCLE_LIFE.items()
            if found[key] < minimum[circle - 1]
        }
        assert short == {}
        # The speed traps stand on Turnerstraße and the main roads near the spawn.
        assert found["speedTraps"] == 0
    check_positions(manifest, [item["camera"] for item in life["speedTraps"]])


def test_no_floodlight_stands_in_an_open_gate_of_the_sports_ground(manifest):
    """REQ-069: a way of 4 m leads through each gate and 5 m on to both sides."""
    life = json.loads((WORLD / manifest["files"]["streetlife"]).read_text(encoding="utf-8"))
    fences = [np.array(item["p"]) for item in life["fences"] if item.get("look") == "mesh"]
    gates = [
        (one[-1], other[0])
        for one in fences
        for other in fences
        if 3.9 < np.linalg.norm(other[0] - one[-1]) < 4.1
    ]
    assert len(gates) == 6
    masts = np.array(life["floodlights"])[:, :2]
    for a, b in gates:
        along = (b - a) / np.linalg.norm(b - a)
        offsets = masts - (a + b) / 2
        beside = np.abs(offsets @ along)
        behind = np.abs(offsets @ np.array([-along[1], along[0]]))
        assert not np.any((beside < 2.2) & (behind < 5)), (a, b)


def test_the_sports_ground_is_shipped_with_its_surfaces_and_lines(manifest):
    header, meshes, _ = decode((WORLD / manifest["files"]["sports"]).read_bytes())
    area = dict.fromkeys(header["materials"], 0.0)
    for mesh in meshes:
        corners = (np.asarray(mesh.tile) + mesh.positions / POSITION_SCALE)[mesh.indices]
        a, b = corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]
        area[mesh.material] += float(np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum() / 2)
    # Square metres; the lines are 12 cm wide, 5 cm on the court.
    assert {name: round(value) for name, value in area.items()} == {
        "turf": 15_851,
        "lawn": 18_324,
        "track": 4_330,
        "court": 831,
        "sand": 292,
        "paint": 539,
    }
    points = np.concatenate([mesh.xz() for mesh in meshes])
    # Everything lies around the middle in the manifest, so the game knows when to load it.
    middle = manifest["sports"]
    assert np.linalg.norm(points - (middle["x"], middle["z"]), axis=1).max() < 300
    assert only_in(manifest, points, 2) + only_in(manifest, points, 1) == len(points)
