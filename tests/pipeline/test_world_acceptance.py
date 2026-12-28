# SPDX-License-Identifier: GPL-3.0-or-later
"""Acceptance checks on the shipped world data.

REQ-002, REQ-004, REQ-018, REQ-049, REQ-059, REQ-067 and REQ-069.
"""

import gzip
import json
import math
import struct
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from shapely import LineString, Point, Polygon, STRtree, polygons

from pipeline.appearance import natural_tone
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


def test_the_shipped_houses_have_their_mapped_colour_but_none_is_bright_purple(manifest):
    with gzip.open(WORLD / manifest["files"]["buildingAppearance"], "rt", encoding="utf-8") as file:
        table = json.load(file)
    tagged = {key: row[1] for key, row in table["rows"].items() if row[1]}
    drawn = {key: table["facades"][key][1] for key in tagged}
    assert drawn == {key: natural_tone(colour) for key, colour in tagged.items()}
    changed = {key: (tagged[key], drawn[key]) for key in tagged if tagged[key] != drawn[key]}
    assert changed == {"3428862": ("#dc8add", "#ddc7dd"), "8528449": ("#89499d", "#998d9d")}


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
    # With the two ends of each net in the school yards: two nets and four nets.
    "fences": (47, 134),  # 52, 150 points
    "signals": (46, 184),  # 52, 205
    "busStops": (27, 27),  # 30, 31
    # The sports ground and the school yards; two goals of the sports ground stand near the edge of
    # the second circle.
    "goals": (4, 18),
    "floodlights": (0, 8),
    "hoops": (6, 5),
    "tables": (0, 3),
    "play": (4, 5),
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


# What the photo (DOP40 of 2024-08-24) and the map show in the three school yards: x, z, heading,
# and the width of a goal or the kind of the play equipment. These numbers come from the survey and
# not from pipeline/yards.py, so a mistake there shows here.
SURVEYED_GOALS = [
    # Feldbergschule, west of the houses: corrected after the photo.
    (-2139.5, -608.5, 1.94, 3),
    (-2150.3, -581.0, -1.20, 3),
    # Turnerschule, the meadow.
    (97.2, 107.6, 2.44, 5),
    (49.5, 147.7, -0.70, 5),
    # Markgrafenschule, the handball court.
    (-1445.6, 325.5, 0.889, 3),
    (-1420.4, 356.5, -2.253, 3),
    # Feldbergschule, the meadow.
    (-2080.1, -677.0, 0.36, 7.32),
    (-2004.2, -648.4, -2.78, 7.32),
]
SURVEYED_HOOPS = [
    # Feldbergschule: corrected after the photo.
    (-2133.6, -620.5, 1.93),
    # Markgrafenschule, the large and the second court.
    (-1422.5, 333.5, 2.46),
    (-1444.5, 349.0, -0.68),
    (-1451.5, 324.0, -2.25),
    (-1470.0, 301.5, 0.89),
    (-1378.0, 383.5, 2.34),
    (-1395.5, 401.5, -0.80),
]
# The photo does not show how a round frame is turned.
SURVEYED_PLAY = [
    # Turnerschule.
    (11.2, 44.7, None, "frame"),
    (9.0, 39.0, 2.46, "beam"),
    (-64.4, 10.0, None, "frame"),
    (-52.5, 13.0, 0.86, "beam"),
    # Markgrafenschule.
    (-1379.0, 483.5, 0.30, "tower"),
    (-1423.0, 295.0, 0.87, "tower"),
    (-1412.0, 313.0, None, "frame"),
    (-1407.5, 314.5, None, "frame"),
    # Feldbergschule.
    (-2111.0, -340.0, 2.01, "matBlue"),
    (-2076.0, -332.0, 2.01, "matWhite"),
    (-1997.0, -644.0, None, "frame"),
    (-2063.5, -521.5, None, "frame"),
    (-2047.9, -514.2, 0.71, "beam"),
]
SURVEYED_NETS = [
    ((64.5, 95.5), (83.6, 79.6)),
    ((-1475.2, 304.9), (-1463.4, 295.8)),
    ((-1391.0, 410.0), (-1370.0, 390.0)),
    ((-2146.7, -611.6), (-2130.0, -605.1)),
    ((-2158.5, -580.8), (-2142.0, -574.4)),
    # These two hang between masts. The mast in the west stands behind the mapped fence, so the
    # net ends before that fence.
    ((-2174.8, -438.8), (-2111.3, -415.0)),
    ((-2212.0, -346.5), (-2148.2, -322.9)),
]
NETS_TO_A_FENCE = SURVEYED_NETS[5:]
# The records of the map and of the sports ground stand before those of the schools.
OLD_FENCES = 105


@pytest.fixture(scope="module")
def life(manifest):
    return json.loads(shipped(manifest, "streetlife"))


def assert_surveyed(records, survey):
    """Each record stands within 5 cm of the survey and faces the same way."""
    assert len(records) == len(survey)
    for (x, z, heading, *more), (at_x, at_z, toward, *rest) in zip(records, survey, strict=True):
        assert math.dist((x, z), (at_x, at_z)) <= 0.05, (x, z)
        assert toward is None or abs(heading - toward) <= 0.01, (x, z)
        assert more == rest, (x, z)


def test_the_equipment_of_the_school_yards_is_shipped_as_surveyed(life):
    """REQ-018: 24 goals, 11 hoops and 13 pieces to play on."""
    assert_surveyed(life["goals"][16:], SURVEYED_GOALS)
    assert_surveyed(life["hoops"][4:], SURVEYED_HOOPS)
    assert_surveyed(life["play"], SURVEYED_PLAY)


def test_the_nets_of_the_school_yards_are_shipped_as_surveyed(life):
    """REQ-018: seven nets of 4 m, each with a gap to every other fence."""
    others = STRtree([LineString(fence["p"]) for fence in life["fences"][:OLD_FENCES]])
    nets = life["fences"][OLD_FENCES:]
    assert len(nets) == len(SURVEYED_NETS)
    for net, (start, end) in zip(nets, SURVEYED_NETS, strict=True):
        first, last = net["p"]
        assert net == {"p": [first, last], "h": 4, "look": "mesh"}
        assert math.dist(last, end) <= 0.05
        if (start, end) in NETS_TO_A_FENCE:
            assert LineString((start, end)).distance(Point(first)) <= 0.05
            assert 0.5 < math.dist(first, start) < 1.5
        else:
            assert math.dist(first, start) <= 0.05
        _, gaps = others.query_nearest(LineString(net["p"]), return_distance=True)
        assert gaps.min() > 0.1


def test_the_older_records_keep_their_numbers(life):
    """REQ-059: names such as goal:3 and the look of a fence count on the order of the lists."""
    assert life["goals"][0] == [-2180.13, -328.04, 1.9496, 7.32]
    assert life["goals"][15] == [-2208.2, -164.5, 0.0174, 5]
    assert life["hoops"][3] == [-2118.74, -288.76, -2.7402]
    assert len(life["hedges"]) == 598
    assert life["hedges"][597]["p"][0] == [-1231.5, -866.1]
    fences = life["fences"]
    assert fences[0]["p"][0] == [-1578.29, 1203.91]
    assert [k for k, fence in enumerate(fences) if fence.get("rail")] == [92, 93]
    assert fences[OLD_FENCES - 1]["p"] == [[-2181.99, -227.3], [-2247.54, -253.18]]


# The gates of the map (barrier=gate, extract of 2026-12-14) within 0.5 m of a mapped fence: x, z,
# the mapped width or 3 m, and the numbers of these fences. Two fences meet at two of the gates.
MAPPED_GATES = {
    266521125: (-1606.28, 1189.43, 3.0, [0]),
    266521126: (-1577.13, 1199.78, 3.0, [0]),
    2297694383: (-66.74, -89.35, 2.0, [33]),
    2297694386: (-54.97, -99.03, 3.6, [33]),
    3849024060: (-2828.06, -948.95, 6.5, [83]),
    3849024088: (-2676.27, -1017.17, 3.0, [77]),
    3849024112: (-2779.41, -1062.45, 6.5, [82]),
    5626476992: (-1068.62, -62.97, 3.0, [13]),
    7096113435: (-189.8, 457.53, 3.0, [15]),
    7096113448: (-205.98, 438.75, 3.0, [4]),
    7391608886: (-1535.98, 253.51, 3.0, [6]),
    7391608887: (-1439.54, 379.17, 3.0, [7]),
    7464671017: (-1221.45, -354.58, 3.0, [18]),
    7611064010: (-1250.54, -222.62, 3.0, [8]),
    7611064011: (-1233.63, -237.82, 3.0, [8]),
    7611064012: (-1235.8, -261.36, 3.0, [8]),
    8510969298: (-1754.88, -1327.35, 3.0, [89]),
    11017821626: (451.62, -472.37, 1.8, [56, 59]),
    11180624478: (-528.69, 213.77, 3.0, [9]),
    11180624498: (-521.05, 199.58, 3.0, [9]),
    11180624499: (-341.31, 70.18, 3.0, [10]),
    11181036277: (-135.93, 112.86, 3.0, [16]),
    11181689678: (395.7, -503.58, 3.0, [57, 58]),
    12368689241: (-420.33, 96.2, 3.0, [10]),
    12795236736: (22.69, -66.11, 3.0, [39]),
    12795236744: (78.58, 192.74, 4.0, [31]),
    12802489095: (-32.51, -123.55, 3.0, [37]),
}
# This gate has locked=yes.
LOCKED_GATE = (-133.54, 128.14)
# A street without a mapped gate crosses fence 83 here.
STREET_THROUGH_A_FENCE = (-2733.77, -1038.03)


def test_the_fences_are_open_at_every_mapped_gate(life):
    """REQ-059: 29 openings at gates and one at a street, in 23 fences."""
    lines = [LineString(fence["p"]) for fence in life["fences"]]
    openings = [
        (number, lines[number].interpolate(along), width)
        for number, fence in enumerate(life["fences"])
        for along, width, _ in fence.get("gates", [])
    ]
    for identifier, (x, z, width, fences) in MAPPED_GATES.items():
        # The point of the gate lies up to 0.5 m beside the line; the opening lies on it.
        found = [(number, wide) for number, at, wide in openings if at.distance(Point(x, z)) <= 0.5]
        assert found == [(number, width) for number in fences], identifier
    assert sum(len(fences) for *_, fences in MAPPED_GATES.values()) == 29
    [street] = [(k, w) for k, at, w in openings if at.distance(Point(STREET_THROUGH_A_FENCE)) < 0.1]
    assert street == (83, 3)
    assert (len(openings), len({number for number, *_ in openings})) == (30, 23)
    assert not any(at.distance(Point(LOCKED_GATE)) < 2 for _, at, _ in openings)


def test_no_hedge_stands_in_the_way_through_an_open_gate(life):
    """REQ-059: three hedges end beside a gate of a fence."""
    cut = {
        number: hedge["gates"] for number, hedge in enumerate(life["hedges"]) if "gates" in hedge
    }
    assert {number: len(gates) for number, gates in cut.items()} == {88: 1, 237: 1, 242: 2}
    assert all(side == 0 and width < 0.7 for gates in cut.values() for _, width, side in gates)


# Square metres in the file of each yard, by the outlines in the map and on the photo.
YARD_AREAS = {
    # The tartan court; the running lane; the long jump of 52, the playgrounds of 407 and 12.
    "yardTurner": {"court": 1092, "track": 387, "sand": 52 + 407 + 12},
    # Two courts; run-up and sprint lanes; the long jump, the playgrounds of the school and the
    # park. The lines are 5 cm wide: 200 m on the handball court and five of 67 m on the lanes.
    "yardMarkgraf": {
        "court": 3247 + 579,
        "track": 24 + 329,
        "sand": 53 + 214 + 248 + 218,
        "paint": 27,
    },
    # The sand with the climbing rock and the two play areas, less 1 m² beside a house.
    "yardFeldberg": {"sand": 89 + 41 + 71 - 1},
}


def test_the_yards_are_shipped_with_their_surfaces(manifest):
    """REQ-018: each surface has its size, and none reaches into a house."""
    houses = STRtree([Polygon(ring) for ring in rings(shipped(manifest, "collision"))])
    assert manifest["yards"].keys() == YARD_AREAS.keys()
    sands = []
    for key, areas in YARD_AREAS.items():
        _, meshes, _ = decode(shipped(manifest, key))
        triangles = {}
        for mesh in meshes:
            corners = (np.asarray(mesh.tile) + mesh.positions / POSITION_SCALE)[mesh.indices]
            triangles.setdefault(mesh.material, []).extend(polygons(corners))
        found = {name: sum(part.area for part in parts) for name, parts in triangles.items()}
        assert found == pytest.approx(areas, abs=1.5)
        every = [part for parts in triangles.values() for part in parts]
        # 0.3 m, and the corners are rounded to the centimetre.
        assert houses.query_nearest(every, return_distance=True)[1].min() > 0.28
        # The game loads the file near this place.
        middle = Point(manifest["yards"][key]["x"], manifest["yards"][key]["z"])
        assert max(middle.hausdorff_distance(part) for part in every) < 160
        sands += triangles["sand"]
    # The equipment stands in the sand, but for the mats and the beam in the bare soil.
    dry = [(x, z) for x, z, *_ in SURVEYED_PLAY if not any(p.covers(Point(x, z)) for p in sands)]
    assert dry == [(-52.5, 13), (-2111, -340), (-2076, -332)]
