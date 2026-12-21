# SPDX-License-Identifier: GPL-3.0-or-later
"""Build the lane graph for traffic and the walking paths for pedestrians from OSM highways.

Usage: python -m pipeline.roadgraph --raw RAW --out OUT
It writes OUT/roadgraph.json: compact UTF-8 JSON in the local frame (x = E - origin E,
z = origin N - N), with coordinates in whole decimetres.
"""

import argparse
import json
import math
import re
from collections import Counter, defaultdict
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from itertools import count as descending_ids
from itertools import pairwise
from pathlib import Path
from typing import NotRequired, TypedDict, cast

import numpy as np
from numpy.typing import NDArray
from shapely import STRtree, get_parts, get_type_id, is_empty, prepare
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point
from shapely.geometry.base import BaseGeometry
from shapely.ops import nearest_points

from . import EXTENT, E, N, area_shape, legacy_area
from .buildings import read_buildings
from .osm import OsmElement, way_line
from .parking import parking_strips
from .roadwidth import carriageway_width, lane_count, road_class

FORMAT = 1
# Coordinates are stored in decimetres.
SCALE = 10
# Road classes that carry cars, with their priority rank at junctions.
RANK = {
    "motorway": 5,
    "trunk": 5,
    "primary": 4,
    "secondary": 3,
    "tertiary": 2,
    "unclassified": 1,
    "residential": 1,
    "living_street": 0,
    "service": 0,
}
# km/h where no usable maxspeed is tagged: 30 in residential streets, 50 on main roads.
DEFAULT_SPEED = {
    "motorway": 100,
    "trunk": 50,
    "primary": 50,
    "secondary": 50,
    "tertiary": 50,
    "unclassified": 30,
    "residential": 30,
    "living_street": 7,
    "service": 20,
}
SPEED_WORDS = {
    "DE:urban": 50,
    "DE:rural": 100,
    "DE:motorway": 130,
    "none": 130,
    "walk": 7,
    "DE:walk": 7,
    "DE:living_street": 7,
}
ZONE = re.compile(r"DE:zone:?(\d+)")
MPH = 1.609344
ACCESS_ROADS = {"driveway", "parking_aisle", "drive-through", "emergency_access"}
NO_ACCESS = {"no", "private"}
FORWARD = {"yes", "true", "1"}
BACKWARD = {"-1", "reverse"}
ROUNDABOUTS = {"roundabout", "circular"}

# Lanes stop this far beyond the widest half carriageway at a junction node.
JUNCTION_MARGIN = 1.0
# Lanes of two ways that simply continue each other stop this short of the shared node.
CONTINUATION_TRIM = 1.0
# Each end of a lane gives up at most this share of its length.
MAX_TRIM_SHARE = 0.4
# Turn curves: Bezier handles at this share of the chord; U-turns at least this long.
HANDLE_SHARE = 0.4
UTURN_REACH = 2.0
CURVE_SAMPLES = 5
# Lateral acceleration for the turn speed in m/s², and the slowest turn in km/h.
LATERAL = 2.0
MIN_TURN_SPEED = 5
STRAIGHT = 0.2
# Mitre joins are at most this many times the offset distance.
MITRE_LIMIT = 2
# Adjust routes only to nearby asphalt. Leave mapped links to undrawn roads intact.
LANE_FIT_REACH = 2.0
LANE_FIT_STEP = 0.75
# Keep the fitted route inside after decimetre packing and simplifying its samples.
LANE_EDGE_CLEARANCE = 0.12
# Where the asphalt is wide enough, a fitted route keeps half a car width (1.8 m) inside its edge.
LANE_CAR_CLEARANCE = 0.9

# Walking paths. Sidewalk widths per research.md §15.3; centres lie half a sidewalk
# beyond the carriageway edge. Untagged sides get a path at the roadside.
SIDEWALK_WIDTHS = {
    "primary": 2.5,
    "secondary": 2.5,
    "tertiary": 2.0,
    "unclassified": 1.8,
    "residential": 1.8,
    "living_street": 1.8,
}
ROADSIDE = 0.8
ROADSIDE_CLASSES = set(SIDEWALK_WIDTHS) - {"living_street"}
WALKWAYS = {"footway", "pedestrian"}
# A roadside path is left out where a mapped footway runs this close along it.
MAPPED_NEAR = 4
WALK_STEP = 10
BUILDING_CLEARANCE = 0.3
# Loose path ends join a vertex of another line within this distance (in decimetres).
SNAP = 30
CORNER_REACH = 20
MIN_COMPONENT = 30
WALK, CROSSING = 0, 1
# Walking links keep this far from vehicle asphalt; it covers the decimetre rounding.
ROAD_CLEARANCE = 0.1
# A walking path may cross vehicle asphalt for at most this length, as a crossing link.
MAX_TRAVERSE = 15

# A local (x, z) point in metres; shapely gives coordinates as variable-length tuples.
XY = tuple[float, ...]
# A walking vertex in whole decimetres.
Key = tuple[int, int]
# A drivable run of a way: way ID, tags, node IDs and points.
Piece = tuple[int, dict[str, str], list[int], list[XY]]


class LaneRecord(TypedDict):
    """One lane or turn connector of roadgraph.json."""

    p: list[int]
    v: int
    to: NotRequired[int]
    j: NotRequired[int]
    next: list[int]
    y: NotRequired[list[int]]


class WalkDocument(TypedDict):
    xz: list[int]
    e: list[int]


class Graph(TypedDict):
    format: int
    unit: float
    nodes: dict[str, list[int]]
    lanes: list[LaneRecord]
    walk: WalkDocument


def speed_limit(value: str | None, kind: str) -> int:
    """Return the speed limit in km/h from a maxspeed value, else the class default."""
    default = DEFAULT_SPEED[kind]
    if value is None:
        return default
    value = value.strip()
    if value.isdecimal():
        return int(value) or default
    if value.endswith("mph") and value[:-3].strip().isdecimal():
        return round(int(value[:-3]) * MPH)
    if match := ZONE.fullmatch(value):
        return int(match[1])
    return SPEED_WORDS.get(value, default)


def dedupe(points: Iterable[XY]) -> list[XY]:
    result: list[XY] = []
    for point in points:
        if not result or point != result[-1]:
            result.append(point)
    return result


def offset_line(points: Sequence[XY], distance: float) -> list[XY]:
    """Shift a polyline sideways. A positive distance is right of the direction of travel.

    In the local frame x points east and z south, so the right-hand normal of a
    direction (dx, dz) is (-dz, dx). Joins are mitred up to MITRE_LIMIT times the distance.
    """
    points = dedupe(points)
    if distance == 0:
        return points
    normals: list[tuple[float, float]] = []
    for (ax, az), (bx, bz) in pairwise(points):
        length = math.hypot(bx - ax, bz - az)
        normals.append((-(bz - az) / length, (bx - ax) / length))
    result: list[XY] = []
    for i, (x, z) in enumerate(points):
        before = normals[max(i - 1, 0)]
        after = normals[min(i, len(normals) - 1)]
        sx, sz = before[0] + after[0], before[1] + after[1]
        square = sx * sx + sz * sz
        if square * MITRE_LIMIT**2 >= 4:
            scale = 2 * distance / square
        elif square:
            scale = MITRE_LIMIT * distance / math.sqrt(square)
        else:
            (sx, sz), scale = before, distance
        result.append((x + sx * scale, z + sz * scale))
    return result


def line_length(points: Sequence[XY]) -> float:
    return sum(math.dist(a, b) for a, b in pairwise(points))


# Every caller passes at least two points, so the loop always returns.
def point_along(points: Sequence[XY], distance: float) -> tuple[int, XY]:  # type: ignore[return]
    """Return the index of the segment holding 'distance' and the point there."""
    travelled = 0.0
    for i, (a, b) in enumerate(pairwise(points)):
        length = math.dist(a, b)
        if distance <= travelled + length or i == len(points) - 2:
            t = min(max((distance - travelled) / length, 0), 1)
            return i, (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        travelled += length


def substring(points: Sequence[XY], start: float, end: float) -> list[XY]:
    """Return the part of a polyline from 'start' to 'end' metres along it."""
    first, head = point_along(points, start)
    last, tail = point_along(points, end)
    return dedupe([head, *points[first + 1 : last + 1], tail])


def trimmed(points: Sequence[XY], start: float, end: float) -> list[XY]:
    length = line_length(points)
    start = min(start, MAX_TRIM_SHARE * length)
    end = min(end, MAX_TRIM_SHARE * length)
    return substring(points, start, length - end)


def heading(a: XY, b: XY) -> float:
    return math.atan2(b[1] - a[1], b[0] - a[0])


def quantise(points: Iterable[XY]) -> list[int]:
    return [round(value * SCALE) for point in points for value in point]


def drivable(tags: Mapping[str, str]) -> bool:
    kind = road_class(tags.get("highway", ""))
    if kind not in RANK or tags.get("area") == "yes":
        return False
    if kind == "service" and tags.get("service") in ACCESS_ROADS:
        return False
    return tags.get("access") not in NO_ACCESS and tags.get("motor_vehicle") not in NO_ACCESS


def directions(tags: Mapping[str, str]) -> tuple[bool, bool]:
    """Return (forward, backward): which way along the OSM way cars may drive."""
    oneway = tags.get("oneway")
    if oneway in BACKWARD:
        return False, True
    implied = tags.get("junction") in ROUNDABOUTS or road_class(tags["highway"]) == "motorway"
    if oneway in FORWARD or (implied and oneway != "no"):
        return True, False
    return True, True


def lane_offset(
    tags: Mapping[str, str], width: float, both: bool, strips: tuple[float, float] = (0.0, 0.0)
) -> float:
    """Return the distance from the centreline to the centre of the right-hand lane.

    Strips are the road widths (own right, own left) that parked cars take (REQ-018, A-45);
    the lanes share the width that is left.
    """
    lanes = lane_count(tags.get("lanes")) or 0
    total = max(lanes, 2 if both else 1)
    right, left = strips
    return width / 2 - right - (width - right - left) / total / 2


def runs(item: OsmElement, radius: float) -> Iterator[tuple[list[int], list[XY]]]:
    """Yield the parts of a way whose vertices lie within 'radius', as (nodes, points)."""
    nodes = item.get("nodes", [])
    geometry = item.get("geometry", [])
    if len(nodes) != len(geometry) or len(nodes) < 2:
        return
    points = list(way_line(geometry).coords)
    run: list[tuple[int, XY]] = []
    for node, point in zip(nodes, points, strict=True):
        if math.hypot(*point) <= radius:
            run.append((node, point))
            continue
        if len(run) >= 2:
            yield [n for n, _ in run], [p for _, p in run]
        run = []
    if len(run) >= 2:
        yield [n for n, _ in run], [p for _, p in run]


def clipped_segments(
    nodes: list[int], points: list[XY], area: BaseGeometry, boundary_ids: Iterator[int]
) -> Iterator[tuple[tuple[int, XY], tuple[int, XY]]]:
    for (a, start), (b, end) in pairwise(zip(nodes, points, strict=True)):
        segment = LineString([start, end])
        if area.covers(segment):
            yield (a, start), (b, end)
            continue
        limits = [
            sorted((part.coords[0], part.coords[-1]), key=lambda xy: math.dist(start, xy))
            for part in line_parts(segment.intersection(area))
        ]
        for left, right in sorted(limits, key=lambda ends: math.dist(start, ends[0])):
            yield (
                (a if left == start else next(boundary_ids), left),
                (b if right == end else next(boundary_ids), right),
            )


def clipped_runs(
    item: OsmElement, radius: float, area: BaseGeometry | None, boundary_ids: Iterator[int]
) -> Iterator[tuple[list[int], list[XY]]]:
    if area is None:
        yield from runs(item, radius)
        return
    nodes = item.get("nodes", [])
    geometry = item.get("geometry", [])
    if len(nodes) != len(geometry) or len(nodes) < 2:
        return
    points = list(way_line(geometry).coords)
    path: list[tuple[int, XY]] = []
    for start, end in clipped_segments(nodes, points, area, boundary_ids):
        if not path or path[-1] != start:
            if path:
                yield [node for node, _ in path], [point for _, point in path]
            path = [start]
        path.append(end)
    if path:
        yield [node for node, _ in path], [point for _, point in path]


@dataclass
class Edge:
    way: int
    tags: dict[str, str]
    kind: str
    start: int
    end: int
    points: list[XY]


@dataclass
class Lane:
    points: list[XY]
    speed: int
    start: int
    end: int
    edge: int
    forward: bool


@dataclass
class Arm:
    edge: int
    at_start: bool
    angle: float
    rank: int


def split_edges(pieces: Sequence[Piece], signal_nodes: set[int]) -> Iterator[Edge]:
    """Split drivable ways at shared nodes, way ends and traffic signals."""
    count = Counter(node for _, _, nodes, _ in pieces for node in nodes)
    ends = {node for _, _, nodes, _ in pieces for node in (nodes[0], nodes[-1])} | signal_nodes
    for way, tags, nodes, points in pieces:
        first = 0
        for i in range(1, len(nodes)):
            if i == len(nodes) - 1 or count[nodes[i]] >= 2 or nodes[i] in ends:
                part = dedupe(points[first : i + 1])
                if len(part) >= 2:
                    yield Edge(way, tags, road_class(tags["highway"]), nodes[first], nodes[i], part)
                first = i


def arms_of(edges: Iterable[Edge]) -> defaultdict[int, list[Arm]]:
    arms: defaultdict[int, list[Arm]] = defaultdict(list)
    for index, edge in enumerate(edges):
        rank = RANK[edge.kind]
        points = edge.points
        arms[edge.start].append(Arm(index, True, heading(points[0], points[1]), rank))
        arms[edge.end].append(Arm(index, False, heading(points[-1], points[-2]), rank))
    return arms


def node_trims(edges: Sequence[Edge], arms: Mapping[int, list[Arm]]) -> dict[int, float]:
    trims: dict[int, float] = {}
    for node, node_arms in arms.items():
        if len(node_arms) == 1:
            trims[node] = 0.0
        elif len(node_arms) == 2:
            trims[node] = CONTINUATION_TRIM
        else:
            widest = max(carriageway_width(edges[arm.edge].tags) for arm in node_arms)
            trims[node] = widest / 2 + JUNCTION_MARGIN
    return trims


class LaneSurface:
    """Local asphalt and an inset for fitting vehicle paths that run off it."""

    def __init__(self, roadway: BaseGeometry | None) -> None:
        self.roadway = roadway
        if roadway is not None:
            prepare(roadway)
        inset: list[BaseGeometry] | NDArray[np.object_] = (
            [] if roadway is None else get_parts(roadway.buffer(-LANE_EDGE_CLEARANCE))
        )
        self.inset = STRtree(inset)
        roomy: list[BaseGeometry] | NDArray[np.object_] = (
            [] if roadway is None else get_parts(roadway.buffer(-LANE_CAR_CLEARANCE))
        )
        self.roomy = STRtree(roomy)

    def fit(self, points: list[XY]) -> list[XY]:
        if len(self.inset) == 0:
            return points
        path = LineString(points)
        # A non-empty inset comes from a roadway.
        if self.roadway.covers(path):  # type: ignore[union-attr]
            return points
        samples = []
        for xy in path.segmentize(LANE_FIT_STEP).coords:
            point = Point(xy)
            samples.append(self.nearest_inside(point, xy))
        fitted = list(LineString(samples).simplify(0.02, preserve_topology=False).coords)
        packed = quantise(fitted)
        if len(set(zip(packed[::2], packed[1::2], strict=True))) < 2:
            return points
        return fitted

    def nearest_inside(self, point: Point, xy: XY) -> XY:
        """The closest point half a car width inside the asphalt, else just inside it."""
        extra = LANE_CAR_CLEARANCE - LANE_EDGE_CLEARANCE
        for tree, reach in ((self.roomy, LANE_FIT_REACH + extra), (self.inset, LANE_FIT_REACH)):
            if len(tree) == 0:
                continue
            # A non-empty tree gives the index of one nearest geometry.
            part = cast(BaseGeometry, tree.geometries[tree.nearest(point)])
            if part.distance(point) <= reach:
                return nearest_points(point, part)[1].coords[0]
        return xy


def build_lanes(
    edges: Sequence[Edge],
    trims: Mapping[int, float],
    signal_stops: Mapping[tuple[int, int, int], float],
    surface: LaneSurface,
) -> list[Lane]:
    lanes = []
    for index, edge in enumerate(edges):
        forward, backward = directions(edge.tags)
        width = carriageway_width(edge.tags)
        strips = parking_strips(edge.tags, width, two_way=forward and backward)
        maxspeed = edge.tags.get("maxspeed")
        for allowed, ahead, points, start, end in (
            (forward, "forward", edge.points, edge.start, edge.end),
            (backward, "backward", edge.points[::-1], edge.end, edge.start),
        ):
            if not allowed:
                continue
            direction = 1 if ahead == "forward" else -1
            # Seen along its own direction, a backward lane has the way's left on its right.
            own = strips if direction == 1 else strips[::-1]
            offset = lane_offset(edge.tags, width, forward and backward, own)
            stop = signal_stops.get((end, edge.way, direction), trims[end])
            line = surface.fit(trimmed(offset_line(points, offset), trims[start], stop))
            speed = speed_limit(edge.tags.get(f"maxspeed:{ahead}", maxspeed), edge.kind)
            lanes.append(Lane(line, speed, start, end, index, ahead == "forward"))
    return lanes


def bezier(a: XY, a_dir: XY, b: XY, b_dir: XY, reach: float) -> list[XY]:
    handles = (
        a,
        (a[0] + a_dir[0] * reach, a[1] + a_dir[1] * reach),
        (b[0] - b_dir[0] * reach, b[1] - b_dir[1] * reach),
        b,
    )
    points: list[XY] = []
    for step in range(CURVE_SAMPLES + 1):
        t = step / CURVE_SAMPLES
        weights = ((1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t**2, t**3)
        points.append(
            (
                sum(w * p[0] for w, p in zip(weights, handles, strict=True)),
                sum(w * p[1] for w, p in zip(weights, handles, strict=True)),
            )
        )
    return points


def unit(a: XY, b: XY) -> tuple[float, float]:
    length = math.dist(a, b)
    return (b[0] - a[0]) / length, (b[1] - a[1]) / length


def connector(incoming: Lane, outgoing: Lane, uturn: bool) -> tuple[list[XY], int]:
    """Return the turn curve from the end of one lane to the start of the next, and its speed."""
    a, b = incoming.points[-1], outgoing.points[0]
    a_dir = unit(incoming.points[-2], a)
    b_dir = unit(b, outgoing.points[1])
    chord = math.dist(a, b)
    reach = max(HANDLE_SHARE * chord, UTURN_REACH) if uturn else HANDLE_SHARE * chord
    turn = abs(math.remainder(heading((0, 0), b_dir) - heading((0, 0), a_dir), math.tau))
    speed = min(incoming.speed, outgoing.speed)
    if turn >= STRAIGHT:
        radius = chord / (2 * math.sin(turn / 2))
        speed = max(MIN_TURN_SPEED, round(min(speed, math.sqrt(LATERAL * radius) * 3.6)))
    return bezier(a, a_dir, b, b_dir, reach), speed


def gives_way(arm: Arm, other: Arm, top: int, bottom: int) -> bool:
    """True if traffic from 'arm' gives way to traffic from 'other' at a junction.

    The higher road class goes first. Between equal classes, the arm on the right goes
    first, except between arms of the top class where lower classes also meet.
    """
    if other.rank != arm.rank:
        return other.rank > arm.rank
    relative = (other.angle - arm.angle) % math.tau
    on_right = math.pi + STRAIGHT < relative < math.tau - STRAIGHT
    return on_right and (arm.rank < top or top == bottom)


def build_graph(
    elements: Iterable[OsmElement],
    footprints: Iterable[BaseGeometry] = (),
    *,
    radius: float | None = None,
    roadway: BaseGeometry | None = None,
    signal_stops: Mapping[tuple[int, int, int], float] | None = None,
) -> Graph:
    """Return the lane graph and walking paths as a JSON-ready dict.

    Footprints are building polygons in EPSG:25832; walking paths keep clear of them.
    Roadway is the drawn vehicle asphalt in the local frame (pipeline/roads.py); only
    crossing links lie on it.
    Signal stops map (OSM node, OSM way, travel direction) to the distance from the node
    to the painted stop line, in metres.
    """
    elements = sorted(
        (item for item in elements if item.get("type") == "way"), key=lambda item: item.get("id", 0)
    )
    area = area_shape() if radius is None and not legacy_area() else None
    if area is not None:
        prepare(area)
    radius = EXTENT if radius is None else radius
    # Positive OSM IDs keep their junctions. Each cut creates an independent dead end.
    boundary_ids = descending_ids(-1, -1)
    pieces = [
        (item.get("id", 0), item["tags"], nodes, points)
        for item in elements
        if drivable(item.get("tags", {}))
        for nodes, points in clipped_runs(item, radius, area, boundary_ids)
    ]
    signal_stops = signal_stops or {}
    edges = list(split_edges(pieces, {node for node, *_ in signal_stops}))
    arms = arms_of(edges)
    trims = node_trims(edges, arms)
    if area is not None:
        for edge in edges:
            if all(directions(edge.tags)):
                for node in (edge.start, edge.end):
                    if node < 0:
                        trims[node] = UTURN_REACH
    node_ids = sorted(arms)
    node_index = {node: i for i, node in enumerate(node_ids)}
    positions: dict[int, XY] = {}
    for edge in edges:
        positions.setdefault(edge.start, edge.points[0])
        positions.setdefault(edge.end, edge.points[-1])

    surface = LaneSurface(roadway)
    lanes = build_lanes(edges, trims, signal_stops, surface)
    records: list[LaneRecord] = [
        {"p": quantise(lane.points), "v": lane.speed, "to": node_index[lane.end], "next": []}
        for lane in lanes
    ]
    arriving: defaultdict[int, list[int]]
    leaving: defaultdict[int, list[int]]
    arriving, leaving = defaultdict(list), defaultdict(list)
    for i, lane in enumerate(lanes):
        arriving[lane.end].append(i)
        leaving[lane.start].append(i)

    def arm_of(lane: Lane) -> Arm:
        (arm,) = [
            arm for arm in arms[lane.end] if arm.edge == lane.edge and arm.at_start != lane.forward
        ]
        return arm

    for node in node_ids:
        dead_end = len(arms[node]) == 1
        for i in arriving[node]:
            for j in leaving[node]:
                uturn = lanes[j].edge == lanes[i].edge and lanes[j].forward != lanes[i].forward
                if uturn and not dead_end:
                    continue
                points, speed = connector(lanes[i], lanes[j], uturn)
                records[i]["next"].append(len(records))
                records.append(
                    {
                        "p": quantise(surface.fit(points)),
                        "v": speed,
                        "j": node_index[node],
                        "next": [j],
                    }
                )
        if len(arms[node]) >= 3:
            ranks = [arm.rank for arm in arms[node]]
            for i in arriving[node]:
                arm = arm_of(lanes[i])
                yields = [
                    j
                    for j in arriving[node]
                    if arm_of(lanes[j]) is not arm
                    and gives_way(arm, arm_of(lanes[j]), max(ranks), min(ranks))
                ]
                if yields:
                    records[i]["y"] = yields

    return {
        "format": FORMAT,
        "unit": 1 / SCALE,
        "nodes": {"id": node_ids, "xz": quantise(positions[node] for node in node_ids)},
        "lanes": records,
        "walk": build_walk(elements, edges, arms, trims, footprints, radius, roadway, area),
    }


def sidewalk(tags: Mapping[str, str], side: str) -> bool | None:
    """Return True, False or None (untagged) for a sidewalk on 'side' of a way."""
    for key in (f"sidewalk:{side}", "sidewalk:both"):
        if key in tags:
            return tags[key] == "yes"
    value = tags.get("sidewalk")
    if value is not None:
        return value in {"both", "yes", side}
    return False if any(key.startswith("sidewalk") for key in tags) else None


def densify(points: Sequence[XY], step: float) -> list[XY]:
    result = [points[0]]
    for a, b in pairwise(points):
        parts = max(1, math.ceil(math.dist(a, b) / step - 1e-9))
        for k in range(1, parts + 1):
            result.append((a[0] + (b[0] - a[0]) * k / parts, a[1] + (b[1] - a[1]) * k / parts))
    return result


def mapped_paths(
    elements: Iterable[OsmElement], radius: float, area: BaseGeometry | None = None
) -> Iterator[tuple[list[XY], int]]:
    boundary_ids = descending_ids(-1, -1)
    for item in elements:
        tags = item.get("tags", {})
        if tags.get("highway") not in WALKWAYS or tags.get("area") == "yes":
            continue
        kind = CROSSING if tags.get("footway") == "crossing" else WALK
        for _, run_points in clipped_runs(item, radius, area, boundary_ids):
            points = dedupe(run_points)
            if len(points) >= 2:
                yield points, kind


def side_paths(
    edges: Sequence[Edge],
    arms: Mapping[int, list[Arm]],
    trims: Mapping[int, float],
    mapped_index: STRtree | None,
) -> tuple[list[tuple[list[XY], int]], defaultdict[tuple[int, bool], dict[str, XY]]]:
    """Return the generated paths as (points, kind) and their ends at each junction arm."""
    ends: defaultdict[tuple[int, bool], dict[str, XY]] = defaultdict(dict)
    paths: list[tuple[list[XY], int]] = []
    for index, edge in enumerate(edges):
        highway = edge.tags["highway"]
        if highway not in SIDEWALK_WIDTHS:
            continue
        half = carriageway_width(edge.tags) / 2
        for side, sign in (("right", 1), ("left", -1)):
            present = sidewalk(edge.tags, side)
            if present:
                offset = half + SIDEWALK_WIDTHS[highway] / 2
            elif present is None and highway in ROADSIDE_CLASSES:
                offset = half + ROADSIDE
            else:
                continue
            start = trims[edge.start] if len(arms[edge.start]) >= 3 else 0
            end = trims[edge.end] if len(arms[edge.end]) >= 3 else 0
            line = trimmed(offset_line(edge.points, sign * offset), start, end)
            if present is None and near_mapped(line, mapped_index):
                continue
            paths.append((line, WALK))
            # Seen from the junction, the way's right side is the arm's right at its
            # start node and the arm's left at its end node.
            ends[(index, True)]["right" if sign > 0 else "left"] = line[0]
            ends[(index, False)]["left" if sign > 0 else "right"] = line[-1]
    return paths, ends


def near_mapped(line: Sequence[XY], mapped_index: STRtree | None) -> bool:
    if mapped_index is None:
        return False
    shape = LineString(line)
    samples = [shape.interpolate(share, normalized=True) for share in (0.25, 0.5, 0.75)]
    return all(
        mapped_index.query(sample, predicate="dwithin", distance=MAPPED_NEAR).size
        for sample in samples
    )


def junction_links(
    arms: Mapping[int, list[Arm]], ends: Mapping[tuple[int, bool], dict[str, XY]]
) -> Iterator[tuple[list[XY], int]]:
    """Yield corner links between neighbouring arms and crossings over each arm."""
    for node in sorted(arms):
        if len(arms[node]) < 3:
            continue
        order = sorted(arms[node], key=lambda arm: (arm.angle, arm.edge, arm.at_start))
        keys = [(arm.edge, arm.at_start) for arm in order]
        sided = [ends[key] for key in keys if key in ends]
        for i, own in enumerate(sided):
            following = sided[(i + 1) % len(sided)]
            if (
                following is not own
                and "right" in own
                and "left" in following
                and math.dist(own["right"], following["left"]) <= CORNER_REACH
            ):
                yield [own["right"], following["left"]], WALK
            if "right" in own and "left" in own:
                yield [own["left"], own["right"]], CROSSING


def clear_parts(
    points: Sequence[XY], kind: int, blocked: STRtree | None
) -> Iterator[tuple[list[XY], int]]:
    """Split a path where it touches a building; yield the free parts."""
    part = [points[0]]
    for a, b in pairwise(points):
        if blocked is not None and blocked.query(LineString([a, b]), predicate="intersects").size:
            if len(part) >= 2:
                yield part, kind
            part = [b]
        else:
            part.append(b)
    if len(part) >= 2:
        yield part, kind


def line_parts(geometry: BaseGeometry) -> NDArray[np.object_]:
    """The line strings of an overlay result; empty results and touching points are dropped."""
    parts = get_parts(geometry)
    return cast(NDArray[np.object_], parts[(get_type_id(parts) == 1) & ~is_empty(parts)])


def road_parts(
    points: list[XY], kind: int, roadway: BaseGeometry | None
) -> Iterator[tuple[list[XY], int]]:
    """Split a walking path at the vehicle asphalt.

    The parts off the asphalt stay walking links. A stretch on the asphalt between two
    such parts, at most MAX_TRAVERSE long, becomes a crossing link; others are dropped.
    """
    line = LineString(points)
    if kind == CROSSING or roadway is None or not roadway.intersects(line):
        yield points, kind
        return
    for part in line_parts(line.difference(roadway)):
        yield list(part.coords), WALK
    for part in line_parts(line.intersection(roadway)):
        ends = [line.project(Point(xy)) for xy in (part.coords[0], part.coords[-1])]
        inner = min(ends) > 0 and max(ends) < line.length
        if inner and part.length <= MAX_TRAVERSE:
            yield list(part.coords), CROSSING


def build_walk(
    elements: Iterable[OsmElement],
    edges: Sequence[Edge],
    arms: Mapping[int, list[Arm]],
    trims: Mapping[int, float],
    footprints: Iterable[BaseGeometry],
    radius: float,
    roadway: BaseGeometry | None = None,
    area: BaseGeometry | None = None,
) -> WalkDocument:
    mapped = list(mapped_paths(elements, radius, area))
    mapped_index = STRtree([LineString(points) for points, _ in mapped]) if mapped else None
    generated, ends = side_paths(edges, arms, trims, mapped_index)
    links = list(junction_links(arms, ends))
    local = [
        affine_transform(footprint, [1, 0, 0, -1, -E, N]).buffer(BUILDING_CLEARANCE)
        for footprint in footprints
    ]
    blocked = STRtree(local) if local else None
    lines = mapped + [(densify(points, WALK_STEP), kind) for points, kind in generated + links]
    if roadway is not None:
        roadway = roadway.buffer(ROAD_CLEARANCE)
        prepare(roadway)
    parts = [
        part
        for points, kind in lines
        for piece, sort in road_parts(points, kind, roadway)
        for part in clear_parts(piece, sort, blocked)
    ]
    if area is not None:
        parts = [
            (list(part.coords), kind)
            for points, kind in parts
            for part in line_parts(LineString(points).intersection(area))
        ]
    return walk_document(parts, roadway, area)


def walk_document(
    parts: Iterable[tuple[list[XY], int]],
    roadway: BaseGeometry | None = None,
    area: BaseGeometry | None = None,
) -> WalkDocument:
    owners: defaultdict[Key, set[int]] = defaultdict(set)
    edges: dict[tuple[Key, Key], int] = {}
    for line, (points, kind) in enumerate(parts):
        keys = [(round(x * SCALE), round(z * SCALE)) for x, z in points]
        for key in keys:
            owners[key].add(line)
        for a, b in pairwise(keys):
            if a != b:
                edges.setdefault((min(a, b), max(a, b)), kind)
    snap(owners, edges, roadway, area)
    kept = keep_large_components(edges)
    vertices = sorted({key for edge in kept for key in edge})
    index = {key: i for i, key in enumerate(vertices)}
    flat: list[int] = []
    for (a, b), kind in sorted(kept.items()):
        flat += [index[a], index[b], kind]
    return {"xz": [value for key in vertices for value in key], "e": flat}


def snap(
    owners: defaultdict[Key, set[int]],
    edges: dict[tuple[Key, Key], int],
    roadway: BaseGeometry | None = None,
    area: BaseGeometry | None = None,
) -> None:
    """Join each loose end to the nearest vertex of another line within SNAP.

    A join stays in the area and off the vehicle asphalt.
    """
    degree = Counter(key for edge in edges for key in edge)
    grid: defaultdict[Key, list[Key]] = defaultdict(list)
    for key in sorted(degree):
        grid[(key[0] // SNAP, key[1] // SNAP)].append(key)
    for end in sorted(key for key, count in degree.items() if count == 1):
        if degree[end] != 1:
            continue
        cx, cz = end[0] // SNAP, end[1] // SNAP
        candidates = [
            (math.dist(end, key), key)
            for gx in (cx - 1, cx, cx + 1)
            for gz in (cz - 1, cz, cz + 1)
            for key in grid[(gx, gz)]
            if not owners[key] & owners[end]
            and math.dist(end, key) <= SNAP
            and not on_road([end, key], roadway)
            and (area is None or area.covers(packed_line([end, key])))
        ]
        if candidates:
            _, nearest = min(candidates)
            edges.setdefault((min(end, nearest), max(end, nearest)), WALK)
            degree[end] += 1
            degree[nearest] += 1


def on_road(keys: Sequence[Key], roadway: BaseGeometry | None) -> bool:
    """True where the straight link between two vertex keys touches the vehicle asphalt."""
    if roadway is None:
        return False
    return roadway.intersects(packed_line(keys))


def packed_line(keys: Sequence[Key]) -> LineString:
    return LineString([(x / SCALE, z / SCALE) for x, z in keys])


def keep_large_components(edges: Mapping[tuple[Key, Key], int]) -> dict[tuple[Key, Key], int]:
    parent: dict[Key, Key] = {}

    def root(key: Key) -> Key:
        parent.setdefault(key, key)
        while parent[key] != key:
            parent[key] = parent[parent[key]]
            key = parent[key]
        return key

    for a, b in edges:
        parent[root(a)] = root(b)
    length: defaultdict[Key, float] = defaultdict(float)
    for a, b in edges:
        length[root(a)] += math.dist(a, b) / SCALE
    return {edge: kind for edge, kind in edges.items() if length[root(edge[0])] >= MIN_COMPONENT}


def encode(document: Mapping[str, object]) -> bytes:
    """Return the compact, deterministic UTF-8 JSON of roadgraph.json."""
    return json.dumps(document, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode(
        "utf-8"
    )


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Build the lane graph and walking paths.")
    parser.add_argument("--raw", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    elements: list[OsmElement] = json.loads((args.raw / "osm.json").read_text(encoding="utf-8"))[
        "elements"
    ]
    lod2 = args.raw / "lod2"
    footprints = [building.footprint for building in read_buildings(lod2)] if lod2.is_dir() else []
    document = build_graph(elements, footprints)
    data = encode(document)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "roadgraph.json").write_bytes(data)
    print(
        f"roadgraph.json: {len(data):,} bytes, {len(document['lanes']):,} lanes, "
        f"{len(document['walk']['e']) // 3:,} walking edges"
    )


if __name__ == "__main__":
    main()
