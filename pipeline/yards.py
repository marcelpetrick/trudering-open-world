# SPDX-License-Identifier: GPL-3.0-or-later
"""The yards of the three schools: sports areas, playgrounds, nets and open gates (CR-09).

Each yard gets a file of surfaces in the format of sports.bin, and records at the end of the lists
in streetlife.json. The map gives the outline of most areas. What only the photo shows is written
here by hand: DOP40 is the orthophoto with pixels of 0.4 m, flown on 2024-08-24.

Positions are in the local frame (x east, z south, metres). Headings are in radians from +x
toward +z.
"""

import json
import struct
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any, NamedTuple

import numpy as np
import shapely
from shapely.geometry import Polygon, box
from shapely.geometry.base import BaseGeometry

from . import sports
from .gates import mapped_ways, trim_hedges, with_gates
from .osm import OsmElement, way_line
from .sports import (
    COURT_LINE,
    LANE_WIDTH,
    LANES,
    OWN_RECORDS,
    XZ,
    Frame,
    Place,
    SportsGround,
    Surface,
    add_street_life,
    frame_of,
    pitch_lines,
    sports_file,
    sports_ground,
)
from .streetlife import encode
from .world_files import MANIFEST, manifest_bytes, renew_checks, unpacked

# An area ends this far (m) before the wall of a house.
HOUSE_GAP = 0.3
# The photo does not tell the height of a net (m).
NET_HEIGHT = 4.0
# Where two areas overlap, the first of these lies on top.
TOP_DOWN = ("sand", "track", "court")


class Area(NamedTuple):
    material: str
    # The number of the mapped way, or the corners by hand.
    outline: int | tuple[XZ, ...]


class Yard(NamedTuple):
    # The key in the manifest, and the file.
    key: str
    filename: str
    areas: tuple[Area, ...]
    # Handball courts, and mapped strips with sprint lanes.
    courts: tuple[Frame, ...] = ()
    sprints: tuple[int, ...] = ()
    # x, z, the heading into the pitch and the width.
    goals: tuple[tuple[float, float, float, float], ...] = ()
    hoops: tuple[Place, ...] = ()
    # x, z, heading and kind (src/street/play.ts).
    play: tuple[tuple[float, float, float, str], ...] = ()
    nets: tuple[tuple[XZ, XZ], ...] = ()


TURNER = Yard(
    "yardTurner",
    "yard-turner.bin",
    areas=(
        Area("court", 48920300),
        Area("track", 220680657),
        # The long jump, under a green cover on the photo.
        Area("sand", 1382053200),
        # The large and the small playground.
        Area("sand", 1382046948),
        Area("sand", 1382046951),
    ),
    # DOP40 2024-08-24: on the meadow; the pitch is smaller than way 48920299.
    goals=((97.2, 107.6, 2.44, 5), (49.5, 147.7, -0.7, 5)),
    play=(
        # DOP40 2024-08-24, partly under trees: the large playground.
        (11.2, 44.7, 0, "frame"),
        (9, 39, 2.46, "beam"),
        # way 1382046951
        (-64.4, 10, 0, "frame"),
        # DOP40 2024-08-24, unsure: in the bare soil.
        (-52.5, 13, 0.86, "beam"),
    ),
    # DOP40 2024-08-24: the south edge of the court.
    nets=(((64.5, 95.5), (83.6, 79.6)),),
)
MARKGRAF = Yard(
    "yardMarkgraf",
    "yard-markgraf.bin",
    areas=(
        Area("court", 1297453382),
        Area("court", 172263647),
        # The long jump: run-up and pit. Then the sprint lanes.
        Area("track", 1297453381),
        Area("sand", 220676307),
        Area("track", 172263648),
        # DOP40 2024-08-24: the playground of the school.
        Area("sand", ((-1391, 475), (-1375, 477), (-1368, 484), (-1371, 493), (-1388, 482.5))),
        # DOP40 2024-08-24: the two parts of the playground in the park, way 25852064.
        Area(
            "sand",
            (
                (-1427.2, 292.2),
                (-1419.4, 290.4),
                (-1409.4, 297.8),
                (-1407.7, 304.4),
                (-1416.1, 310),
                (-1423.9, 304.4),
                (-1427.7, 297.8),
            ),
        ),
        Area(
            "sand",
            (
                (-1421.7, 311.1),
                (-1406.1, 306.7),
                (-1400.6, 311.1),
                (-1401, 319.6),
                (-1413.9, 320.4),
                (-1421, 316.7),
            ),
        ),
    ),
    # DOP40 2024-08-24, like the goals, hoops, play equipment and nets below.
    courts=(Frame(-1433, 341, 0.889, 40, 20),),
    sprints=(172263648,),
    goals=((-1445.6, 325.5, 0.889, 3), (-1420.4, 356.5, -2.253, 3)),
    hoops=(
        (-1422.5, 333.5, 2.46),
        (-1444.5, 349, -0.68),
        (-1451.5, 324, -2.25),
        (-1470, 301.5, 0.89),
        # The second court.
        (-1378, 383.5, 2.34),
        (-1395.5, 401.5, -0.8),
    ),
    play=(
        (-1379, 483.5, 0.3, "tower"),
        (-1423, 295, 0.87, "tower"),
        (-1412, 313, 0, "frame"),
        (-1407.5, 314.5, 0, "frame"),
    ),
    nets=(
        ((-1475.2, 304.9), (-1463.4, 295.8)),
        ((-1391, 410), (-1370, 390)),
    ),
)
FELDBERG = Yard(
    "yardFeldberg",
    "yard-feldberg.bin",
    # DOP40 2024-08-24, like everything in this yard.
    areas=(
        Area("sand", ((-2002.6, -645.6), (-1993.8, -649.2), (-1990.7, -640.4), (-1999.4, -636.7))),
        # The two play areas between the houses.
        Area("sand", ((-2063.5, -527.5), (-2059.5, -521.5), (-2062.5, -517), (-2067, -518))),
        Area(
            "sand",
            ((-2048, -521), (-2042.5, -518), (-2047.5, -508.5), (-2053.5, -511.5), (-2050.5, -517)),
        ),
    ),
    # The meadow of the school.
    goals=((-2080.1, -677, 0.36, 7.32), (-2004.2, -648.4, -2.78, 7.32)),
    play=(
        # The mats of the high jump, beside the infield of the track.
        (-2111, -340, 2.01, "matBlue"),
        (-2076, -332, 2.01, "matWhite"),
        # The climbing rock in the sand.
        (-1997, -644, 0, "frame"),
        (-2063.5, -521.5, 0, "frame"),
        (-2047.9, -514.2, 0.71, "beam"),
    ),
    nets=(
        # Behind the goals of way 903087571.
        ((-2146.7, -611.6), (-2130, -605.1)),
        ((-2158.5, -580.8), (-2142, -574.4)),
        # Between the pitches with artificial turf, from the fence in the west to a mast.
        ((-2174.14, -438.55), (-2111.3, -415)),
        ((-2210.67, -346.01), (-2148.2, -322.9)),
    ),
)
YARDS: tuple[Yard, ...] = (TURNER, MARKGRAF, FELDBERG)


def houses(data: bytes) -> list[Polygon]:
    """The footprints of collision.bin with their courtyards."""
    [count] = struct.unpack_from("<I", data)
    offset = 4
    found: list[Polygon] = []
    for _ in range(count):
        [size] = struct.unpack_from("<H", data, offset)
        points = np.frombuffer(data, "<f4", size * 2, offset + 2).reshape(-1, 2).tolist()
        offset += 2 + size * 8
        if Polygon(points).exterior.is_ccw:
            found.append(Polygon(points))
        else:
            # A courtyard follows its house.
            around = found[-1]
            found[-1] = Polygon(around.exterior, [*around.interiors, points])
    return found


def sprint_lines(frame: Frame) -> BaseGeometry:
    """The lines between and beside the lanes along the middle of a strip."""
    edges = [(lane - LANES / 2) * LANE_WIDTH for lane in range(LANES + 1)]
    half = frame.length / 2, COURT_LINE / 2
    lines = [box(-half[0], v - half[1], half[0], v + half[1]) for v in edges]
    return frame.place(shapely.union_all(lines))


def yard_surfaces(
    yard: Yard, ways: Mapping[int, Polygon], footprints: Sequence[BaseGeometry]
) -> list[Surface]:
    shapes = [
        (
            area.material,
            ways[area.outline] if isinstance(area.outline, int) else Polygon(area.outline),
        )
        for area in yard.areas
    ]
    reach = box(*shapely.union_all([shape for _, shape in shapes]).bounds).buffer(1)
    taken = shapely.union_all([house for house in footprints if house.intersects(reach)])
    taken = taken.buffer(HOUSE_GAP)
    paint = [
        *(court.place(pitch_lines("handball", court.length, court.width)) for court in yard.courts),
        *(sprint_lines(frame_of(ways[key])) & ways[key] for key in yard.sprints),
    ]
    lines = shapely.union_all(paint) - taken
    surfaces: list[Surface] = []
    for material in TOP_DOWN:
        whole = shapely.union_all([shape for name, shape in shapes if name == material]) - taken
        surfaces.append(Surface(material, whole))
        taken |= whole
    return [*surfaces, Surface("paint", lines)]


def yard_life(yard: Yard) -> dict[str, list[Any]]:
    """The records of a yard for streetlife.json."""
    return {
        "goals": [list(goal) for goal in yard.goals],
        "hoops": [list(hoop) for hoop in yard.hoops],
        "play": [list(site) for site in yard.play],
        "fences": [
            {"p": [list(end) for end in net], "h": NET_HEIGHT, "look": "mesh"} for net in yard.nets
        ],
    }


def yards(elements: Sequence[OsmElement], footprints: Sequence[BaseGeometry]) -> list[SportsGround]:
    """The yards in the order of YARDS. A map of another place has none."""
    wanted = {
        area.outline for yard in YARDS for area in yard.areas if isinstance(area.outline, int)
    }
    ways = {
        item["id"]: Polygon(way_line(item["geometry"]))
        for item in elements
        if item["type"] == "way" and item.get("id") in wanted and item.get("geometry")
    }
    if not ways:
        return []
    if lost := sorted(wanted - ways.keys()):
        raise ValueError(
            f"The map has lost the ways {lost} of the school yards. "
            "Check the numbers in pipeline/yards.py against the map."
        )
    return [
        SportsGround(tuple(yard_surfaces(yard, ways, footprints)), yard_life(yard))
        for yard in YARDS
    ]


def yard_files(grounds: Sequence[SportsGround]) -> dict[str, tuple[str, bytes]]:
    """The name and the content of each yard file, by its key in the manifest."""
    files: dict[str, tuple[str, bytes]] = {}
    for yard, ground in zip(YARDS, grounds, strict=False):
        if data := sports_file(ground):
            files[yard.key] = (yard.filename, data)
    return files


def yard_middles(grounds: Sequence[SportsGround]) -> dict[str, dict[str, int]]:
    """Where the game loads each yard file."""
    return {yard.key: ground.middle() for yard, ground in zip(YARDS, grounds, strict=False)}


def school_life(
    life: Mapping[str, Any],
    elements: Sequence[OsmElement],
    ground: SportsGround,
    grounds: Sequence[SportsGround],
) -> dict[str, Any]:
    """The street life with the sports ground, then the yards, and with the open gates."""
    result = add_street_life(life, ground)
    for yard in grounds:
        for key, records in yard.life.items():
            result[key] = [*result[key], *records]
    for kind in ("hedge", "fence"):
        result[f"{kind}s"] = with_gates(result[f"{kind}s"], kind, elements, sports.FENCES)
    result["hedges"] = trim_hedges(result["hedges"], result["fences"])
    return result


def mapped_life(life: Mapping[str, Any], elements: Sequence[OsmElement]) -> dict[str, Any]:
    """The street life of a built world without what school_life adds, but with the gates."""
    fences = life["fences"]
    ways = mapped_ways(fences, "fence", elements, sports.FENCES)
    return dict(life) | {
        "fences": [
            fence
            for fence, way in zip(fences, ways, strict=True)
            if way is not None or fence.get("rail")
        ],
        # Only the benches of the sports ground have a heading.
        "benches": [bench for bench in life["benches"] if len(bench) == 2],
    }


def update_world(raw: Path, world: Path) -> str:
    """Write the sports ground, the yards and the gates into a built world.

    The surfaces of the sports ground itself need a full build.
    """
    manifest = json.loads((world / MANIFEST).read_text(encoding="utf-8"))
    names = manifest["files"]
    path = world / names["streetlife"]
    elements = json.loads((raw / "osm.json").read_text(encoding="utf-8"))["elements"]
    outlines = unpacked(names["collision"], (world / names["collision"]).read_bytes())
    grounds = yards(elements, houses(outlines))
    before = mapped_life(json.loads(path.read_text(encoding="utf-8")), elements)
    life = school_life(before, elements, sports_ground(elements), grounds)
    files = yard_files(grounds)
    path.write_bytes(encode(life))
    for filename, data in files.values():
        (world / filename).write_bytes(data)
    if files:
        names |= {key: filename for key, (filename, _) in files.items()}
        manifest["yards"] = yard_middles(grounds)
    # The game compares the size of each file with the manifest (REQ-080).
    renew_checks(manifest, world, path.name, *(filename for filename, _ in files.values()))
    (world / MANIFEST).write_bytes(manifest_bytes(manifest))
    counts = {key: len(life[key]) for key in OWN_RECORDS}
    counts["gates"] = sum(len(item.get("gates", [])) for item in [*life["fences"], *life["hedges"]])
    return "\n".join(
        [
            f"{path.name}: " + ", ".join(f"{key} {count}" for key, count in counts.items()),
            *(f"{filename}: {len(data):,} bytes" for filename, data in files.values()),
        ]
    )
