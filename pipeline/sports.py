# SPDX-License-Identifier: GPL-3.0-or-later
"""The sports ground and the school yard at Feldbergstraße (REQ-069).

It makes sports.bin (a road file with other materials: turf, lawn, track, court, sand and paint)
and adds goals, floodlights, hoops, tables, benches and fences to streetlife.json.

The map gives the outline of each pitch and of the track. It does not give the lines, the goals,
the masts or the tables. The lines have their real sizes. What the photo (DOP40) shows is written
here by hand; docs/requirements.md lists it as an assumption.

Positions are in the local frame (x east, z south, metres). Headings are in radians from +x
toward +z.
"""

import json
import math
from collections import defaultdict
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from itertools import pairwise
from pathlib import Path
from typing import Any, NamedTuple

import numpy as np
import shapely
from numpy.typing import NDArray
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import substring

from .osm import OsmElement, relation_polygon, way_line
from .roads import (
    Across,
    Lift,
    Mesh,
    Part,
    Vec,
    clip_surfaces,
    encode,
    join,
    polygons,
    tile_box,
    tiles,
    triangulate,
)
from .streetlife import encode as encode_streetlife
from .world_files import MANIFEST, manifest_bytes, renew_checks

FILENAME = "sports.bin"
MATERIALS = ("turf", "lawn", "track", "court", "sand", "paint")
# The keys of streetlife.json that only this builder fills.
OWN_RECORDS = ("goals", "floodlights", "hoops", "tables")
# Metres above the ground: the surface, and the lines on it.
SURFACE_LIFT = 0.03
LINE_LIFT = 0.05
XZ = tuple[float, float]


class Pitch(NamedTuple):
    """What the map does not tell about a pitch."""

    # The surface to draw; None keeps the photo.
    ground: str | None
    # The lines: football, halves (outline and halfway line), handball or none.
    lines: str
    # The lines lie this far (m) inside the mapped outline.
    margin: float
    # Width of the goals in metres; 0 for none.
    goal: float = 0
    hoops: int = 0
    benches: bool = False
    # Inside the high fence around the artificial turf.
    fenced: bool = False


PITCHES: dict[int, Pitch] = {
    # Artificial turf: bright green on the photo, with white lines 1.5 m inside the edge.
    187633249: Pitch("turf", "football", 1.5, 7.32, benches=True, fenced=True),
    101068333: Pitch("turf", "football", 1.5, 7.32, benches=True, fenced=True),
    101068335: Pitch("turf", "halves", 1.5, 7.32, fenced=True),
    # Natural grass: two pitches in the west and the one inside the track.
    101068341: Pitch("lawn", "football", 2, 7.32),
    101068343: Pitch("lawn", "football", 2, 7.32),
    101068337: Pitch("lawn", "football", 1.5, 7.32, benches=True),
    # The court of 40 m by 20 m beside the club house.
    187633247: Pitch("court", "handball", 0.3, 3, hoops=4),
    187633250: Pitch("sand", "none", 0),
    # The park in the south, and the asphalt pitches west of the school.
    545220811: Pitch(None, "none", 1, 5),
    903087571: Pitch(None, "none", 1, 3),
    799417941: Pitch(None, "none", 0.5, hoops=1),
}
# The running track, the pitch inside it, and the strip for the long jump.
TRACK = 2525810
FIELD = 101068337
JUMP = 187633248
# The paved half circle for the high jump lies on this side of the pitch.
APRON: XZ = (-2095, -335)
# The finish line crosses the track here, seen from the middle of the pitch.
FINISH: XZ = (-2007, -418)
LANES = 4
LANE_WIDTH = 1.22
# The sand pit at each end of the long jump strip.
PIT = 8

# The mapped fence around the two grass pitches in the west.
FENCES = (230886019,)
# The feet of the floodlight masts on the photo.
MASTS: tuple[XZ, ...] = (
    (-2174.8, -438.8),
    (-2191.5, -394.4),
    (-2212, -346.5),
    (-2111.3, -415),
    # On the photo it stands 1.5 m further south, in the way through the open east gate.
    (-2129.2, -369.8),
    (-2148.2, -322.9),
    (-2165, -276.7),
    (-2179.6, -240.6),
)
# Table tennis tables in the school yard: x, z and the heading of the long side.
TABLES: tuple[tuple[float, float, float], ...] = (
    (-2022, -512, 2.0),
    (-2018.5, -510.4, 2.0),
    (-2015, -508.8, 2.0),
)

LINE = 0.12
COURT_LINE = 0.05
BENCH_GAP = 2.2
BENCH_FROM_MIDDLE = 5
HOOP_GAP = 0.6
FENCE_GAP = 3.5
FENCE_LOW = 2.0
FENCE_HIGH = 4.0
# Half the width of an open gate.
GATE = 2


@dataclass(frozen=True)
class Frame:
    """A rectangle: its middle, the heading of its long side, and its size in metres."""

    x: float
    z: float
    heading: float
    length: float
    width: float

    def at(self, u: float, v: float) -> XZ:
        """The place u metres along the long side and v metres across it, from the middle."""
        c, s = math.cos(self.heading), math.sin(self.heading)
        return self.x + c * u - s * v, self.z + s * u + c * v

    def along(self, x: float, z: float) -> float:
        return (x - self.x) * math.cos(self.heading) + (z - self.z) * math.sin(self.heading)

    def place(self, shape: BaseGeometry) -> BaseGeometry:
        c, s = math.cos(self.heading), math.sin(self.heading)
        return affine_transform(shape, [c, -s, s, c, self.x, self.z])

    def toward_middle(self, u: float, v: float, facing: float) -> list[float]:
        """A record x, z and heading; `facing` counts from the heading of the frame."""
        x, z = self.at(u, v)
        angle = self.heading + facing
        return [
            round(x, 2),
            round(z, 2),
            round(math.atan2(math.sin(angle), math.cos(angle)), 4) + 0.0,
        ]


@dataclass(frozen=True)
class Surface:
    material: str
    shape: BaseGeometry
    # The middle and direction of a pitch with stripes.
    frame: Frame | None = None


@dataclass(frozen=True)
class SportsGround:
    surfaces: tuple[Surface, ...] = ()
    # New records for streetlife.json, by their key there.
    life: dict[str, list[Any]] = field(default_factory=dict)
    # Mapped fences that become high mesh fences, and the pieces that stand between their gates.
    fences: tuple[tuple[LineString, list[dict[str, Any]]], ...] = ()

    def middle(self) -> dict[str, int]:
        """The middle of all surfaces, in whole metres."""
        west, north, east, south = shapely.union_all([item.shape for item in self.surfaces]).bounds
        return {"x": round((west + east) / 2), "z": round((north + south) / 2)}


def frame_of(outline: BaseGeometry) -> Frame:
    """The smallest rectangle around the outline."""
    corners = shapely.get_coordinates(shapely.minimum_rotated_rectangle(outline))[:4]
    short, long = sorted((math.dist(corners[k], corners[k + 1]), k) for k in (0, 1))
    dx, dz = corners[long[1] + 1] - corners[long[1]]
    # The long side runs both ways; the way to the east counts.
    if dx < 0:
        dx, dz = -dx, -dz
    x, z = corners.mean(axis=0)
    return Frame(float(x), float(z), math.atan2(dz, dx), long[0], short[0])


def outline(length: float, width: float, line: float) -> BaseGeometry:
    """A rectangle around the middle; its line lies inside."""
    u, v = length / 2, width / 2
    return box(-u, -v, u, v) - box(line - u, line - v, u - line, v - line)


def end_box(end: float, depth: float, width: float, line: float) -> BaseGeometry:
    """The lines of a box in front of the goal line at u = `end`."""
    low, high = sorted((end, end - math.copysign(depth, end)))
    whole = box(low, -width / 2, high, width / 2)
    return whole - box(low + line, line - width / 2, high - line, width / 2 - line)


def circle_line(u: float, v: float, radius: float, line: float) -> BaseGeometry:
    middle = Point(u, v)
    return middle.buffer(radius, quad_segs=16) - middle.buffer(radius - line, quad_segs=16)


def football_lines(length: float, width: float) -> BaseGeometry:
    """The lines of a football pitch with the sizes of the Laws of the Game."""
    field_area = box(-length / 2, -width / 2, length / 2, width / 2)
    parts = [halves_lines(length, width), circle_line(0, 0, 9.15, LINE), Point(0, 0).buffer(0.15)]
    for side in (-1, 1):
        end = side * length / 2
        spot = end - side * 11
        penalty = box(min(end, end - side * 16.5), -20.16, max(end, end - side * 16.5), 20.16)
        parts += [
            end_box(end, 16.5, 40.32, LINE),
            end_box(end, 5.5, 18.32, LINE),
            Point(spot, 0).buffer(0.15),
            circle_line(spot, 0, 9.15, LINE) - penalty,
            *(circle_line(end, v * width / 2, 1, LINE) & field_area for v in (-1, 1)),
        ]
    return shapely.union_all(parts)


def halves_lines(length: float, width: float) -> BaseGeometry:
    middle = box(-LINE / 2, -width / 2, LINE / 2, width / 2)
    return outline(length, width, LINE) | middle


def handball_lines(length: float, width: float) -> BaseGeometry:
    """The lines of a handball court: goal areas at 6 m, dashes at 9 m and the 7 m marks."""
    court = box(-length / 2, -width / 2, length / 2, width / 2)
    parts = [
        outline(length, width, COURT_LINE),
        box(-COURT_LINE / 2, -width / 2, COURT_LINE / 2, width / 2),
    ]
    for side in (-1, 1):
        end = side * length / 2
        goal = LineString([(end, -1.5), (end, 1.5)])
        parts.append(goal.buffer(6 + COURT_LINE / 2) - goal.buffer(6 - COURT_LINE / 2))
        throw = goal.buffer(9).exterior
        steps = np.arange(0, throw.length, 0.3)
        parts += [substring(throw, at, at + 0.15).buffer(COURT_LINE / 2) for at in steps]
        mark = end - side * 7
        parts.append(box(mark - COURT_LINE / 2, -0.5, mark + COURT_LINE / 2, 0.5))
    return shapely.union_all(parts) & court


LINES = {"football": football_lines, "halves": halves_lines, "handball": handball_lines}


def pitch_lines(kind: str, length: float, width: float) -> BaseGeometry:
    """The painted lines around the middle of a pitch, with the long side along the first axis."""
    draw = LINES.get(kind)
    return draw(length, width) if draw else Polygon()


def pitch_life(pitch: Pitch, frame: Frame, life: dict[str, list[Any]]) -> None:
    """Goals, hoops and team benches of one pitch."""
    u, v = frame.length / 2 - pitch.margin, frame.width / 2 - pitch.margin
    if pitch.goal:
        for end, facing in ((u, math.pi), (-u, 0.0)):
            life["goals"].append([*frame.toward_middle(end, 0, facing), pitch.goal])
    if pitch.hoops == 1:
        life["hoops"].append(frame.toward_middle(-frame.length / 2 - HOOP_GAP, 0, 0))
    elif pitch.hoops:
        for side in (-1, 1):
            for along in (-u / 2, u / 2):
                away = side * (frame.width / 2 + HOOP_GAP)
                life["hoops"].append(frame.toward_middle(along, away, -side * math.pi / 2))
    if pitch.benches:
        for along in (-BENCH_FROM_MIDDLE, BENCH_FROM_MIDDLE):
            life["benches"].append(frame.toward_middle(along, v + BENCH_GAP, -math.pi / 2))


def track_surfaces(ring: BaseGeometry, field_frame: Frame, jump: BaseGeometry) -> list[Surface]:
    """The red ring with its lanes, the paved half circle and the long jump."""
    inner = shapely.union_all(
        [Polygon(hole) for part in shapely.get_parts(ring) for hole in part.interiors]
    )
    side = math.copysign(1, field_frame.along(*APRON))
    end, wide = side * field_frame.length / 2, 10 * field_frame.length
    apron = inner & field_frame.place(
        box(min(end, end + side * wide), -wide, max(end, end + side * wide), wide)
    )
    strip = frame_of(jump)
    pits = jump & strip.place(
        box(-strip.length, -strip.width, PIT - strip.length / 2, strip.width)
        | box(strip.length / 2 - PIT, -strip.width, strip.length, strip.width)
    )
    lanes = [
        inner.buffer(LANE_WIDTH * lane, quad_segs=8).boundary.buffer(COURT_LINE / 2)
        for lane in range(LANES + 1)
    ]
    along = field_frame.along(*FINISH)
    across = math.copysign(
        wide,
        (FINISH[1] - field_frame.z) * math.cos(field_frame.heading)
        - (FINISH[0] - field_frame.x) * math.sin(field_frame.heading),
    )
    finish = field_frame.place(LineString([(along, 0), (along, across)])).buffer(COURT_LINE)
    ground = shapely.union_all([ring, apron, jump])
    return [
        Surface("sand", pits),
        Surface("track", ground - pits),
        Surface("paint", shapely.union_all([*lanes, finish]) & ring),
    ]


def gate_points(line: BaseGeometry, paths: Sequence[LineString]) -> list[BaseGeometry]:
    return [line.intersection(path) for path in paths if path.intersects(line)]


def fence_pieces(
    line: BaseGeometry, height: float, gates: Sequence[BaseGeometry]
) -> list[dict[str, Any]]:
    """The parts of a fence that stand beside its open gates."""
    rest = line - shapely.union_all([gate.buffer(GATE) for gate in gates]) if gates else line
    return [
        {
            "p": [[round(x, 2), round(z, 2)] for x, z in shapely.get_coordinates(part).tolist()],
            "h": height,
            "look": "mesh",
        }
        for part in shapely.get_parts(rest)
    ]


def high_fence(
    inside: Sequence[tuple[Frame, BaseGeometry]], paths: Sequence[LineString]
) -> Iterator[dict[str, Any]]:
    """The fence around the artificial turf: high behind the goals, with a gate beside a pitch."""
    around = frame_of(shapely.union_all([shape for _, shape in inside]))
    u, v = around.length / 2 + FENCE_GAP, around.width / 2 + FENCE_GAP
    corners = [around.at(*corner) for corner in ((-u, -v), (u, -v), (u, v), (-u, v), (-u, -v))]
    gates = [
        Point(around.at(around.along(frame.x, frame.z), side))
        for frame, _ in inside
        for side in (-v, v)
    ]
    for side, (a, b) in enumerate(pairwise(corners)):
        line = LineString([a, b])
        height = FENCE_HIGH if side % 2 else FENCE_LOW
        yield from fence_pieces(line, height, [*gates, *gate_points(line, paths)])


def sports_ground(elements: Sequence[OsmElement]) -> SportsGround:
    """Read the sports ground from the map. A map of another place has none."""
    wanted = {*PITCHES, JUMP, *FENCES}
    ways = {
        item["id"]: way_line(item["geometry"])
        for item in elements
        if item["type"] == "way" and item.get("id") in wanted and item.get("geometry")
    }
    tracks = [item for item in elements if item["type"] == "relation" and item.get("id") == TRACK]
    lost = len(wanted) - len(ways) + 1 - len(tracks)
    if not ways and not tracks:
        return SportsGround()
    if lost:
        raise ValueError(
            f"The map has lost {lost} of the sports ground at Feldbergstraße. "
            "Check the numbers in pipeline/sports.py against the map."
        )
    paths = [
        way_line(item["geometry"])
        for item in elements
        if item["type"] == "way" and "highway" in item.get("tags", {}) and item.get("geometry")
    ]
    shapes = {identifier: Polygon(ways[identifier]) for identifier in (*PITCHES, JUMP)}
    frames = {identifier: frame_of(shape) for identifier, shape in shapes.items()}
    life: dict[str, list[Any]] = defaultdict(list)
    surfaces: list[Surface] = []
    for identifier, pitch in PITCHES.items():
        frame = frames[identifier]
        pitch_life(pitch, frame, life)
        if pitch.ground:
            surfaces.append(Surface(pitch.ground, shapes[identifier], frame))
        size = frame.length - 2 * pitch.margin, frame.width - 2 * pitch.margin
        surfaces.append(Surface("paint", frame.place(pitch_lines(pitch.lines, *size))))
    ring = relation_polygon(tracks[0], {})
    surfaces += track_surfaces(ring, frames[FIELD], shapes[JUMP])
    fenced = [(frames[key], shapes[key]) for key, pitch in PITCHES.items() if pitch.fenced]
    life["fences"] = list(high_fence(fenced, paths))
    lit = [frames[key] for key, pitch in PITCHES.items() if pitch.lines in {"football", "halves"}]
    for x, z in MASTS:
        near = min(lit, key=lambda frame: math.dist((x, z), (frame.x, frame.z)))
        life["floodlights"].append([x, z, round(math.atan2(near.z - z, near.x - x), 4)])
    life["tables"] = [list(table) for table in TABLES]
    mapped = tuple(
        (ways[key], fence_pieces(ways[key], FENCE_LOW, gate_points(ways[key], paths)))
        for key in FENCES
    )
    return SportsGround(tuple(surfaces), dict(life), mapped)


def stripes(frame: Frame) -> Across:
    """Centimetres along the pitch, for the stripes of the mower."""

    def across(x: Vec, z: Vec) -> NDArray[np.int16]:
        along = (x - frame.x) * math.cos(frame.heading) + (z - frame.z) * math.sin(frame.heading)
        return np.column_stack((np.rint(along * 100), np.zeros(len(x)))).astype("<i2")

    return across


def level(value: float) -> Lift:
    return lambda x, _: np.full(len(x), value)


def sports_file(ground: SportsGround) -> bytes | None:
    """The surfaces as a road file; None without a sports ground."""
    drawn = [surface for surface in ground.surfaces if not surface.shape.is_empty]
    if not drawn:
        return None
    meshes: list[Mesh] = []
    bounds = shapely.total_bounds(np.asarray([surface.shape for surface in drawn], dtype=object))
    for tile in sorted(tiles(bounds)):
        parts: defaultdict[str, list[Part]] = defaultdict(list)
        for material, shape, frame in ((s.material, s.shape, s.frame) for s in drawn):
            lift = level(LINE_LIFT if material == "paint" else SURFACE_LIFT)
            mown = stripes(frame) if frame and material in {"turf", "lawn"} else None
            pieces = clip_surfaces(polygons([shape]), tile_box(tile))
            if found := triangulate(pieces, tile, lift, mown):
                parts[material].append(found)
        meshes += [
            Mesh(tile, material, *join(parts[material]))
            for material in MATERIALS
            if parts[material]
        ]
    return encode(meshes, [], {}, MATERIALS)


def add_street_life(life: Mapping[str, Any], ground: SportsGround) -> dict[str, Any]:
    """The street life with the furniture of the sports ground, new records last."""
    fences = list(life["fences"])
    for line, pieces in ground.fences:
        fences = [item for item in fences if not line.buffer(0.1).covers(LineString(item["p"]))]
        fences += pieces
    result: dict[str, Any] = dict(life) | {"fences": fences}
    for key in OWN_RECORDS:
        result[key] = []
    for key, records in ground.life.items():
        result[key] = [*result[key], *records]
    return result


def update_world(raw: Path, world: Path) -> str:
    """Write goals, floodlights, hoops and tables into a built world; the rest stays as it is.

    The surfaces, the benches and the fences need a full build.
    """
    path = world / "streetlife.json"
    life = json.loads(path.read_text(encoding="utf-8"))
    elements = json.loads((raw / "osm.json").read_text(encoding="utf-8"))["elements"]
    ground = sports_ground(elements)
    own = {key: ground.life.get(key, []) for key in OWN_RECORDS}
    path.write_bytes(encode_streetlife(life | own))
    # The game compares the size of each file with the manifest (REQ-080).
    manifest = json.loads((world / MANIFEST).read_text(encoding="utf-8"))
    renew_checks(manifest, world, path.name)
    (world / MANIFEST).write_bytes(manifest_bytes(manifest))
    return f"{path.name}: " + ", ".join(f"{key} {len(records)}" for key, records in own.items())
