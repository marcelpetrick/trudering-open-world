# SPDX-License-Identifier: GPL-3.0-or-later
"""Street life: markings, lights, lamps, signs, bus stops, hedges, fences, bins and speed traps.

All positions are in the local frame (x east, z south, metres). Headings are radians
from local +X toward +Z and give the direction a sign face or lamp arm points to.
"""

import json
import math
import unicodedata
from collections import defaultdict
from collections.abc import Callable, Container, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any, NotRequired, TypedDict, cast

from shapely import STRtree, prepare, unary_union, union_all
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import linemerge, nearest_points

from . import E, N, area_shape, circles, legacy_area
from .osm import STREET, OsmElement, way_line
from .parking import parking_sides, parking_strips
from .roadgraph import directions
from .roadwidth import carriageway_width, lane_count, metric_width, road_class

# Higher numbers are more important roads. A lower rank gives way to a higher one.
RANKS = {
    "motorway": 6,
    "trunk": 5,
    "primary": 4,
    "secondary": 3,
    "tertiary": 2,
    "unclassified": 1,
    "residential": 1,
    "living_street": 0,
}
LANE_LINE_CLASSES = {"motorway", "trunk", "primary", "secondary", "tertiary"}
ONE_WAY: dict[str | None, int] = {"yes": 1, "-1": -1}

# Marking sizes (German RMS, urban values), in metres.
LINE_WIDTH = 0.12
LANE_DASH: list[float] = [3, 6]
CENTRE_LINE_MIN_WIDTH = 5
EDGE_LINE_MIN_WIDTH = 6
EDGE_INSET = 0.3
BAR_WIDTH = 0.5
GIVE_WAY_DASH = [0.5, 0.25]
ZEBRA_LENGTH = 4
ZEBRA_DASH = [0.5, 0.5]
FORD_DASH = [0.5, 0.2]
# Lines end this far beyond the widest half width at a junction.
JUNCTION_MARGIN = 1
GIVE_WAY_GAP = 0.5
# A give-way or stop bar moves at most this much farther back to clear the crossing road.
ENTRY_SEARCH = 15
# Half the length of a crossing along the road, and the stop line gap before it.
CROSSING_HALF = 2
STOP_GAP = 1
MANHOLE_SPACING = 40
# Signal poles stand this far beyond the carriageway edge and this far past the stop line.
SIGNAL_SETBACK = 0.6
POLE_AHEAD = 0.5
SIGNAL_POLE_GAP = 0.5
# Allow the crossing section to widen past the estimated roadway by this much per side.
CROSSING_EDGE_MARGIN = 6
# A signalled crossing this close to a junction serves only the approach to it.
SIGNAL_LOOKAHEAD = 25

LIT = {"yes", "automatic", "24/7"}
LAMP_START = 15
LAMP_SPACING = 30
LAMP_SETBACK = 0.5
LAMP_MIN_GAP = 12
# A street with a mapped lamp this close keeps only its mapped lamps.
MAPPED_LAMP_REACH = 20
# Lamps, cameras and their poles keep this far from building footprints.
CLEARANCE = 0.5
# REQ-018: a mapped object on a carriageway moves to the sidewalk edge if it is this close.
MAX_SHIFT = 3
BUS_STOP_SETBACK = 1

# Traffic signs stand this far beyond the carriageway edge.
SIGN_SETBACK = 0.6
ZONE_SIGN_DISTANCE = 3
PRIORITY_SIGN_DISTANCE = 10
# A priority sign is not repeated for the same direction within this distance.
PRIORITY_SIGN_GAP = 80
BUS_SIGN_OFFSET = 3

HEDGE_HEIGHT = 1.2
FENCE_HEIGHT = 1.0
# Match the rendered furniture widths in src/street/furniture.ts.
HEDGE_WIDTH = 0.8
FENCE_WIDTH = 0.05
# The packed road and furniture coordinates can each round by half a centimetre per axis.
BARRIER_CLEARANCE = 0.02
BIN_SETBACK = 0.5
BENCH_SETBACK = 0.6
BOLLARD_SETBACK = 0.3
POINT_PROP_SETBACK = 0.5
# Allow for every traffic body, including the 4.9 by 1.9 m van and packed pose rounding.
PARK_HALF_LENGTH = 2.47
PARK_HALF_WIDTH = 0.97
PARK_KERB_GAP = 1.01
# Preserve at least 2 m of nominal driving width beside inferred residential parking.
PARK_SPACING = 34
PARK_START = 12
PARK_SPAWN_GAP = 18
PARK_EDGE_SEARCH = 3
# A traffic car (1.9 m) on a lane centre line misses a parked car (1.94 m) beyond this distance.
PARK_LANE_CLEARANCE = 1.95
EMPTY_PARKING = Polygon()
# Mapped traffic_sign codes the client can draw (src/street/signFaces.ts SIGN_CODES).
MAPPED_SIGN_CODES = {"205", "306", "274.1", "274-50", "224"}
# A generated sign gives way to a mapped sign of the same code this close.
MAPPED_SIGN_REACH = 30

# Speed traps: on Turnerstraße and the 50 km/h main road nearest to the car spawn.
TRAP_CLASSES = {"primary", "secondary", "tertiary"}
TRAP_LIMIT = 50
MAX_TRAPS = 2
# Gates start 40 m from the point nearest the spawn and step out in 10 m until clear.
TRAP_OFFSETS = range(40, 101, 10)
# Roads up to this much farther than the nearest one may hold the second camera.
TRAP_SEARCH = 60
# A gate keeps this far from junction nodes, and a camera this far from bus stops.
TRAP_JUNCTION_GAP = 15
TRAP_STOP_GAP = 10
CAMERA_SETBACK = 0.8
TRAP_REACH = 10
LIMIT_SIGN_DISTANCE = 20

# A local (x, z) point: a shapely coordinate, a computed pair or the start of a record.
XY = Sequence[float]
Pair = tuple[float, float]
# A sign post: x, z, heading and the sign code.
SignRecord = list[float | str]


class Marking(TypedDict):
    """A painted line: width, optional dash pattern and the points."""

    w: float
    d: NotRequired[list[float] | None]
    p: list[list[float]]


class Light(TypedDict):
    x: float
    z: float
    heading: float
    kind: str
    group: int


# Lane approach (node, way, travel direction) and its record (node, travel heading, group).
Approach = tuple[int, int, int]
ApproachRecord = tuple[int, float, int]
# A car light, its stop line, the approach, the stop distance and the approach record.
Signal = tuple[Light, Marking, Approach, float, ApproachRecord]


@dataclass
class Street:
    identifier: int
    nodes: list[int]
    line: LineString
    tags: dict[str, str]
    kind: str
    width: float

    @property
    def rank(self) -> int:
        return RANKS[self.kind]

    @property
    def oneway(self) -> int:
        return ONE_WAY.get(self.tags.get("oneway"), 0)

    @property
    def lanes(self) -> int:
        return lane_count(self.tags.get("lanes")) or (1 if self.oneway else 2)


@dataclass
class Crossing:
    node: int
    point: tuple[float, ...]
    street: Street
    index: int
    # "signals", "zebra", "plain", or "lights" (a traffic_signals node without a crossing).
    kind: str


# The street, the index of the node, the travel direction to the node and the step.
Arm = tuple[Street, int, tuple[float, float], int]


def unit(dx: float, dz: float) -> Pair:
    length = math.hypot(dx, dz)
    return dx / length, dz / length


def right_of(direction: XY) -> Pair:
    """Return the right-hand normal of a travel direction (x east, z south)."""
    return -direction[1], direction[0]


def along(
    point: XY, direction: XY, distance: float, normal: XY = (0, 0), offset: float = 0
) -> Pair:
    return (
        point[0] + direction[0] * distance + normal[0] * offset,
        point[1] + direction[1] * distance + normal[1] * offset,
    )


def rounded(points: Iterable[XY]) -> list[list[float]]:
    return [[round(x, 2) + 0, round(z, 2) + 0] for x, z in points]


def read_streets(elements: Iterable[OsmElement], radius: float | None) -> Iterator[Street]:
    disks = [(Point(x, z), r) for x, z, r in circles(radius)]
    for item in elements:
        tags = item.get("tags", {})
        kind = road_class(tags.get("highway", ""))
        coords, nodes = item.get("geometry", []), item.get("nodes", [])
        if (
            item["type"] != "way"
            or kind not in RANKS
            or len(coords) != len(nodes)
            or len(nodes) < 2
        ):
            continue
        line = way_line(coords)
        if any(line.distance(centre) <= r for centre, r in disks):
            yield Street(item["id"], nodes, line, tags, kind, carriageway_width(tags))


def node_arms(streets: Iterable[Street]) -> defaultdict[int, list[Arm]]:
    """Map each node to its arms: (street, index of the node, travel direction to the node)."""
    arms: defaultdict[int, list[Arm]] = defaultdict(list)
    for street in streets:
        points = list(street.line.coords)
        for i, node in enumerate(street.nodes):
            for j in (i - 1, i + 1):
                if 0 <= j < len(points) and points[j] != points[i]:
                    toward = unit(points[i][0] - points[j][0], points[i][1] - points[j][1])
                    arms[node].append((street, i, toward, j - i))
    return arms


def junction_reach(arms: Sequence[Arm]) -> float:
    return max(street.width / 2 for street, *_ in arms) + JUNCTION_MARGIN


def arm_point(arms: Sequence[Arm]) -> tuple[float, ...]:
    street, i, *_ = arms[0]
    return street.line.coords[i]


def junctions(arms_by_node: Mapping[int, list[Arm]], circle: BaseGeometry) -> dict[int, list[Arm]]:
    return {
        node: arms
        for node, arms in arms_by_node.items()
        if len(arms) >= 3 and circle.contains(Point(arm_point(arms)))
    }


def allowed(street: Street, sign: int) -> bool:
    """True when traffic may drive along the street in line order (sign 1) or against it (-1)."""
    return street.oneway in (0, sign)


def drives_toward(street: Street, step: int) -> bool:
    """True when traffic may drive along the arm to the node.

    `step` is -1 for an arm before the node in line order and +1 for one after it.
    """
    return allowed(street, -step)


def heading(direction: XY) -> float:
    # Adding 0 turns -0.0 into 0.0, so the half turn is always +pi.
    return round(math.atan2(direction[1] + 0, direction[0] + 0), 4) + 0


def read_crossings(
    elements: Iterable[OsmElement], streets: Iterable[Street], circle: BaseGeometry
) -> Iterator[Crossing]:
    positions: dict[int, tuple[Street, int]] = {}
    crossings: dict[tuple[int, str], Crossing] = {}
    for way in streets:
        for i, node in enumerate(way.nodes):
            positions.setdefault(node, (way, i))
    for item in elements:
        tags = item.get("tags", {})
        lights = item["type"] == "node" and tags.get("highway") == "traffic_signals"
        if "crossing" not in tags and tags.get("highway") != "crossing" and not lights:
            continue
        for node in item.get("nodes", [item["id"]]):
            street, i = positions.get(node, (None, 0))
            if street and circle.contains(Point(street.line.coords[i])):
                kind = "lights" if lights and "crossing" not in tags else crossing_kind(tags)
                # The crossing record adds pedestrian heads to a car signal at the same node.
                key = (node, "lights" if kind == "signals" else kind)
                if key not in crossings or kind == "signals":
                    crossings[key] = Crossing(node, street.line.coords[i], street, i, kind)
    yield from crossings.values()


def crossing_kind(tags: Mapping[str, str]) -> str:
    if tags.get("crossing") == "traffic_signals":
        return "signals"
    markings = tags.get("crossing:markings")
    zebra = (
        markings == "zebra"
        or tags.get("crossing_ref") == "zebra"
        or (tags.get("crossing") in ("zebra", "marked") and markings in (None, "yes"))
    )
    return "zebra" if zebra else "plain"


def street_direction(street: Street, index: int) -> Pair:
    points = street.line.coords
    a, b = (index - 1, index) if index > 0 else (index, index + 1)
    return unit(points[b][0] - points[a][0], points[b][1] - points[a][1])


def across(centre: XY, direction: XY, half: float, width: float, dash: list[float]) -> Marking:
    normal = right_of(direction)
    ends = [along(centre, normal, -half), along(centre, normal, half)]
    return {"w": width, "d": dash, "p": rounded(ends)}


def has_lane_lines(street: Street) -> bool:
    markings = street.tags.get("lane_markings")
    if markings in ("yes", "no"):
        return markings == "yes"
    if street.oneway:
        return street.kind in LANE_LINE_CLASSES
    return street.width >= CENTRE_LINE_MIN_WIDTH


def lane_offsets(street: Street) -> Iterator[tuple[float, list[float] | None]]:
    """Yield (offset, dash) for every line along the street; dash None is solid."""
    half = street.width / 2
    if has_lane_lines(street):
        count = street.lanes if street.oneway else max(2, street.lanes)
        forward, backward = directions(street.tags)
        # Lines divide the width the parked cars leave; a negative offset lies to the right.
        right, left = parking_strips(street.tags, street.width, two_way=forward and backward)
        lane = (street.width - right - left) / count
        middle = count // 2
        for k in range(1, count):
            solid = not street.oneway and count >= 4 and k == middle and count % 2 == 0
            yield -half + right + k * lane, None if solid else LANE_DASH
    if street.width >= EDGE_LINE_MIN_WIDTH:
        yield -(half - EDGE_INSET), None
        yield half - EDGE_INSET, None


def line_parts(shape: BaseGeometry) -> Iterator[BaseGeometry]:
    if shape.geom_type == "LineString":
        if not shape.is_empty:
            yield shape
    else:
        for member in getattr(shape, "geoms", []):
            yield from line_parts(member)


def street_lines(street: Street, cuts: BaseGeometry, circle: BaseGeometry) -> Iterator[Marking]:
    for offset, dash in lane_offsets(street):
        line = street.line.offset_curve(offset) if offset else street.line
        for part in line_parts(line.difference(cuts).intersection(circle)):
            item: Marking = {"w": LINE_WIDTH, "p": rounded(part.coords)}
            if dash:
                item["d"] = dash
            yield item


def cut_zones(
    streets: Iterable[Street],
    junction_arms: Mapping[int, Sequence[Arm]],
    crossings: Iterable[Crossing],
) -> BaseGeometry:
    zones = []
    for arms in junction_arms.values():
        zones.append(Point(arm_point(arms)).buffer(junction_reach(arms)))
    for item in crossings:
        if item.kind != "plain":
            half = item.street.width
            direction = street_direction(item.street, item.index)
            normal = right_of(direction)
            band = LineString([along(item.point, normal, -half), along(item.point, normal, half)])
            zones.append(band.buffer(CROSSING_HALF + STOP_GAP, cap_style="flat"))
    return unary_union(zones)


def give_way_lines(
    junction_arms: Mapping[int, Sequence[Arm]], signalled: Container[int]
) -> Iterator[Marking]:
    for node, arms in junction_arms.items():
        if node in signalled:
            continue
        top = max(street.rank for street, *_ in arms)
        for arm in arms:
            street, i, toward, step = arm
            if street.rank < top and drives_toward(street, step):
                distance = give_way_distance(arms, arm)
                yield bar_before(street, street.line.coords[i], toward, distance, GIVE_WAY_DASH)


def bar_ends(street: Street, point: XY, toward: XY, distance: float) -> tuple[Pair, Pair]:
    """A bar across the approach half (or the full width on a one-way road)."""
    half = street.width / 2
    start = along(point, toward, -distance)
    normal = right_of(toward)
    first = along(start, normal, -half) if street.oneway else start
    return first, along(start, normal, half)


def bar_before(
    street: Street, point: XY, toward: XY, distance: float, dash: list[float] | None
) -> Marking:
    item: Marking = {"w": BAR_WIDTH, "p": rounded(bar_ends(street, point, toward, distance))}
    if dash:
        item["d"] = dash
    return item


def entry_distance(arm: Arm, others: Sequence[Street], start: float, gap: float) -> float:
    """How far before the node the bar of an arm lies.

    At least `start`, and far enough back that the whole bar keeps `gap` from every
    carriageway in `others` (searched up to ENTRY_SEARCH farther back).
    """
    street, i, toward, _ = arm
    point = street.line.coords[i]

    def clears(distance: float) -> bool:
        bar = LineString(bar_ends(street, point, toward, distance))
        return all(bar.distance(other.line) >= other.width / 2 + gap - 1e-6 for other in others)

    if clears(start):
        return start
    low, high = start, start + ENTRY_SEARCH
    for _ in range(20):
        middle = (low + high) / 2
        low, high = (low, middle) if clears(middle) else (middle, high)
    return high


def give_way_distance(arms: Sequence[Arm], arm: Arm) -> float:
    """The give-way bar keeps GIVE_WAY_GAP from the carriageways of the highest class."""
    top = max(street.rank for street, *_ in arms)
    majors = [street for street, *_ in arms if street.rank == top]
    major = max(street.width / 2 for street in majors)
    return entry_distance(arm, majors, major + GIVE_WAY_GAP, GIVE_WAY_GAP)


def stop_distance(arms: Sequence[Arm], arm: Arm) -> float:
    """A signal stop line keeps JUNCTION_MARGIN from the other carriageways of the junction."""
    others = [street for street, *_ in arms if street is not arm[0]]
    return entry_distance(arm, others, junction_reach(arms), JUNCTION_MARGIN)


def crossing_lines(
    crossings: Iterable[Crossing], crossing_paint: BaseGeometry | None = None
) -> Iterator[Marking]:
    for item in crossings:
        direction = street_direction(item.street, item.index)
        half = item.street.width / 2
        if item.kind == "zebra":
            line = across(item.point, direction, half, ZEBRA_LENGTH, ZEBRA_DASH)
            if crossing_paint is None or not crossing_paint.intersects(LineString(line["p"])):
                yield line
        elif item.kind == "signals":
            for side in (-1, 1):
                centre = along(item.point, direction, side * CROSSING_HALF)
                yield across(centre, direction, half, LINE_WIDTH, FORD_DASH)


def dot(a: XY, b: XY) -> float:
    return a[0] * b[0] + a[1] * b[1]


# An arm continues the main arm when they are driven at least 120 degrees apart.
THROUGH_DOT = -0.5


def arm_groups(arms: Sequence[Arm]) -> list[int]:
    """Signal group per arm: 0 for the main (highest, then widest) arm and the arm that
    continues it (the one driven most nearly the other way, if at least 120 degrees from
    it), 1 for every other arm."""
    main = max(range(len(arms)), key=lambda k: (arms[k][0].rank, arms[k][0].width))
    through = min(
        (k for k in range(len(arms)) if k != main), key=lambda k: dot(arms[k][2], arms[main][2])
    )
    through = through if dot(arms[through][2], arms[main][2]) <= THROUGH_DOT else main
    return [0 if k in (main, through) else 1 for k in range(len(arms))]


def street_name(street: Street) -> str:
    return unicodedata.normalize("NFC", street.tags.get("name", ""))


def crossing_group(
    item: Crossing, junction_arms: Mapping[int, Sequence[Arm]], signalled: Iterable[int]
) -> int:
    """The group of the street's arm at the nearest signalled junction within reach, else 0.

    OSM often splits a street between the crossing and the junction. Then the arm of the
    same named street at a signalled junction within reach gives the group.
    """
    line = item.street.line
    here = line.project(Point(item.point))
    near = [
        (abs(line.project(Point(point)) - here), node)
        for node, point in zip(item.street.nodes, line.coords, strict=True)
        if node in signalled
    ]
    near = [pair for pair in near if pair[0] <= SIGNAL_LOOKAHEAD]
    if near:
        arms = junction_arms[min(near)[1]]
        return next(
            (
                group
                for (street, i, _, step), group in zip(arms, arm_groups(arms), strict=True)
                if street is item.street and (item.index == i or (step > 0) == (item.index > i))
            ),
            0,
        )
    name = street_name(item.street)
    reach = sorted(
        (distance, node)
        for node in signalled
        if name
        and (distance := math.dist(arm_point(junction_arms[node]), item.point)) <= SIGNAL_LOOKAHEAD
    )
    for _, node in reach:
        arms = junction_arms[node]
        for (street, *_), group in zip(arms, arm_groups(arms), strict=True):
            if street_name(street) == name:
                return group
    return 0


def signal_approach(
    street: Street, index: int, toward: Pair, sign: int, stop_distance: float, group: int
) -> Signal:
    """Return the car light, its stop line, the lane approach it controls, the stop
    distance, and the approach record (node, travel heading, group) for traffic lanes."""
    point = street.line.coords[index]
    normal = right_of(toward)
    pole = along(
        point, toward, POLE_AHEAD - stop_distance, normal, street.width / 2 + SIGNAL_SETBACK
    )
    back = (-toward[0], -toward[1])
    light = light_record(pole, back, "car", group)
    node = street.nodes[index]
    approach = (node, street.identifier, sign)
    bar = bar_before(street, point, toward, stop_distance, None)
    return light, bar, approach, stop_distance, (node, heading(toward), group)


def light_record(position: XY, facing: XY, kind: str, group: int) -> Light:
    x, z = rounded([position])[0]
    return {"x": x, "z": z, "heading": heading(facing), "kind": kind, "group": group}


def approach_signs(item: Crossing, junction_arms: Container[int]) -> list[int]:
    """Directions (1 along the line, -1 against it) that get a light at a crossing."""
    here = item.street.line.project(Point(item.point))
    ahead = behind = False
    for node in item.street.nodes:
        if node in junction_arms and node != item.node:
            point = item.street.line.coords[item.street.nodes.index(node)]
            distance = item.street.line.project(Point(point)) - here
            ahead |= 0 < distance <= SIGNAL_LOOKAHEAD
            behind |= -SIGNAL_LOOKAHEAD <= distance < 0
    signs = [1] if ahead and not behind else [-1] if behind and not ahead else [1, -1]
    return [sign for sign in signs if allowed(item.street, sign)]


def crossing_signals(item: Crossing, junction_arms: Container[int], group: int) -> Iterator[Signal]:
    direction = street_direction(item.street, item.index)
    for sign in approach_signs(item, junction_arms):
        toward = (direction[0] * sign, direction[1] * sign)
        yield signal_approach(
            item.street, item.index, toward, sign, CROSSING_HALF + STOP_GAP, group
        )


def crossing_section(
    roadway: BaseGeometry, point: XY, normal: XY, reach: float
) -> BaseGeometry | None:
    """Pick the asphalt span of this crossing, clear of adjoining carriageways."""
    transect = LineString([along(point, normal, -reach), along(point, normal, reach)])
    centre = Point(point)
    span = min(line_parts(transect.intersection(roadway)), key=centre.distance, default=None)
    return span if span is not None and span.distance(centre) <= MAX_SHIFT else None


def pedestrian_lights(
    item: Crossing,
    group: int,
    roadway: BaseGeometry | None,
    place_light: Callable[[Light], Light | None],
) -> Iterator[Light]:
    """Pedestrians cross the street of the car group and walk while its cars stand."""
    direction = street_direction(item.street, item.index)
    normal = right_of(direction)
    half = item.street.width / 2
    reach = half + CROSSING_EDGE_MARGIN
    for side in (-1, 1):
        outward = (normal[0] * side, normal[1] * side)
        # A nearby pole can move along the crossing within its painted sides.
        for shift in (0, -1, 1, -2, 2):
            point = along(item.point, direction, shift * SIGNAL_SETBACK)
            if roadway is None:
                edge_distance = half
            else:
                span = crossing_section(roadway, point, normal, reach)
                if span is None:
                    continue
                edge_distance = max(
                    dot((x - point[0], z - point[1]), outward) for x, z in span.coords
                )
                if not 0 <= edge_distance < reach - 0.01:
                    continue
            spot = along(point, outward, edge_distance + SIGNAL_SETBACK)
            facing = (-outward[0], -outward[1])
            if placed := place_light(light_record(spot, facing, "ped", group)):
                yield placed
                break


def junction_signals(arms: Sequence[Arm]) -> Iterator[Signal]:
    for arm, group in zip(arms, arm_groups(arms), strict=True):
        street, i, toward, step = arm
        if drives_toward(street, step):
            distance = stop_distance(arms, arm)
            yield signal_approach(street, i, toward, -step, distance, group)


def signalled_junctions(crossings: Iterable[Crossing], junction_arms: Container[int]) -> set[int]:
    nodes = set()
    for item in crossings:
        if item.kind == "lights" and item.node in junction_arms:
            nodes.add(item.node)
        elif item.kind in ("signals", "lights"):
            here = item.street.line.project(Point(item.point))
            for node in item.street.nodes:
                point = Point(item.street.line.coords[item.street.nodes.index(node)])
                if (
                    node in junction_arms
                    and abs(item.street.line.project(point) - here) <= SIGNAL_LOOKAHEAD
                ):
                    nodes.add(node)
    return nodes


def covers(light: Light, point: XY, toward: XY) -> bool:
    """True when a car light stands upstream of `point` and faces traffic driving `toward` it."""
    offset = (light["x"] - point[0], light["z"] - point[1])
    return (
        math.cos(light["heading"] - math.atan2(-toward[1], -toward[0])) > 0.9
        and offset[0] * toward[0] + offset[1] * toward[1] < 0
        and math.hypot(*offset) <= SIGNAL_LOOKAHEAD + CROSSING_HALF + STOP_GAP
    )


def missing_arms(
    lights: Sequence[Light], junction_arms: Mapping[int, Sequence[Arm]], signalled: Iterable[int]
) -> Iterator[Signal]:
    """Light the arms of a signalled junction that no crossing light serves yet."""
    for node in sorted(signalled):
        arms = junction_arms[node]
        point = arm_point(arms)
        for arm, group in zip(arms, arm_groups(arms), strict=True):
            street, i, toward, step = arm
            served = any(
                light["group"] == group and covers(light, point, toward) for light in lights
            )
            if drives_toward(street, step) and not served:
                distance = stop_distance(arms, arm)
                yield signal_approach(street, i, toward, -step, distance, group)


def traffic_lights(
    crossings: Iterable[Crossing],
    junction_arms: Mapping[int, Sequence[Arm]],
    signalled: Iterable[int],
    place_light: Callable[[Light], Light | None],
    clip_bar: Callable[[Marking], Iterable[Marking]],
    roadway: BaseGeometry | None,
) -> tuple[list[Light], list[Marking], dict[Approach, float], list[ApproachRecord]]:
    """Return the light records, their stop lines, the stop distance per lane approach and
    the sorted approach records. A car light that cannot stand is dropped with its stop
    line and approach; a pedestrian light that cannot stand is dropped."""
    candidates: list[Signal]
    ped_crossings: list[tuple[Crossing, int]]
    candidates, ped_crossings = [], []
    for item in crossings:
        if item.kind == "lights" and item.node in junction_arms:
            candidates += junction_signals(junction_arms[item.node])
        elif item.kind in ("signals", "lights"):
            group = crossing_group(item, junction_arms, signalled)
            candidates += crossing_signals(item, junction_arms, group)
            if item.kind == "signals":
                ped_crossings.append((item, group))

    def fitted(items: Iterable[Signal]) -> Iterator[Signal]:
        for original, bar, approach, distance, record in items:
            parts = clip_bar(bar)
            # One approach gets one contiguous stop bar, even when the pavement is divided.
            longest = max(parts, key=lambda part: LineString(part["p"]).length, default=None)
            if longest is not None and (light := place_light(original)):
                yield light, longest, approach, distance, record

    candidates += missing_arms([light for light, *_ in candidates], junction_arms, signalled)
    pairs = list(fitted(candidates))
    peds = [
        head
        for item, group in ped_crossings
        for head in pedestrian_lights(item, group, roadway, place_light)
    ]
    return (
        [light for light, *_ in pairs] + peds,
        [bar for _, bar, *_ in pairs],
        {approach: distance for _, _, approach, distance, _ in pairs},
        sorted({record for *_, record in pairs}),
    )


def pose_at(line: BaseGeometry, distance: float) -> tuple[Pair, Pair]:
    """Return the point at `distance` along the line and the unit direction there."""
    before = line.interpolate(max(0, distance - 0.01))
    after = line.interpolate(min(line.length, distance + 0.01))
    point = line.interpolate(distance)
    return (point.x, point.y), unit(after.x - before.x, after.y - before.y)


def stations(line: BaseGeometry, start: float, spacing: float) -> Iterator[tuple[int, Pair, Pair]]:
    """Yield (k, point, direction) every `spacing` metres from `start`."""
    k = 0
    while start + k * spacing < line.length:
        yield k, *pose_at(line, start + k * spacing)
        k += 1


def street_chains(streets: Iterable[Street]) -> Iterator[tuple[BaseGeometry, list[Street]]]:
    """Join the ways of one named street end to end.

    Yield (line, ways): the joined line runs the way of its first way, and `ways` are the
    ways along it. Unnamed ways stay alone.
    """
    groups: defaultdict[tuple[str, str | int], list[Street]] = defaultdict(list)
    for street in streets:
        name = street.tags.get("name")
        groups[("name", name) if name else ("way", street.identifier)].append(street)
    for members in groups.values():
        for merged in line_parts(linemerge([street.line for street in members])):
            line = merged
            ways = [street for street in members if line.distance(street.line) < 1e-6]
            start, end = ways[0].line.coords[0], ways[0].line.coords[-1]
            if line.project(Point(start)) > line.project(Point(end)):
                line = line.reverse()
            yield line, ways


def nearest_way(ways: Iterable[Street], point: XY) -> Street:
    return min(ways, key=lambda street: street.line.distance(Point(point)))


def manholes(
    streets: Iterable[Street], cuts: BaseGeometry, circle: BaseGeometry
) -> list[list[float]]:
    covers = []
    for line, ways in street_chains(streets):
        for k, point, direction in stations(line, MANHOLE_SPACING / 2, MANHOLE_SPACING):
            side = 1 if k % 2 == 0 else -1
            width = nearest_way(ways, point).width
            spot = along(point, right_of(direction), side * width / 4)
            if not cuts.contains(Point(spot)) and circle.contains(Point(spot)):
                covers.append(rounded([spot])[0])
    return covers


def toward_road(point: XY, streets: Iterable[Street]) -> Pair:
    """Unit direction from a point to the nearest street centreline; +x when there is none."""
    nearest = min((street.line for street in streets), key=Point(point).distance, default=None)
    if nearest is None or nearest.distance(Point(point)) == 0:
        return 1, 0
    target = nearest.interpolate(nearest.project(Point(point)))
    return unit(target.x - point[0], target.y - point[1])


def settle(
    point: XY,
    streets: Iterable[Street],
    blocked: Callable[[XY], bool],
    placeable: Callable[[XY], bool],
    setback: float,
) -> XY | None:
    """Return where a mapped object stands, or None (REQ-018 placement).

    A point in (or within CLEARANCE of) a building footprint is dropped. A point on a
    carriageway moves square to the nearest street, `setback` beyond the sidewalk edge on
    the side it is on (the right of the line when on it), if that edge is at most
    MAX_SHIFT away and the new spot is free; otherwise it is dropped.
    """
    if blocked(point):
        return None
    if placeable(point):
        return point
    street = min(streets, key=lambda item: item.line.distance(Point(point)))
    foot, direction = pose_at(street.line, street.line.project(Point(point)))
    if street.width / 2 - math.dist(point, foot) > MAX_SHIFT:
        return None
    normal = right_of(direction)
    side = -1 if dot((point[0] - foot[0], point[1] - foot[1]), normal) < 0 else 1
    spot = along(foot, normal, side * (street.width / 2 + setback))
    return spot if placeable(spot) else None


def element_point(item: OsmElement) -> Pair:
    """The centre of a node, or of a way's geometry, in the local frame."""
    centre = way_line(item.get("geometry") or [item, item]).centroid
    return centre.x, centre.y


def tagged(
    elements: Iterable[OsmElement], key: str, value: str, circle: BaseGeometry
) -> Iterator[tuple[OsmElement, Pair]]:
    for item in elements:
        if item.get("tags", {}).get(key) == value and item["type"] in ("node", "way"):
            point = element_point(item)
            if circle.contains(Point(point)):
                yield item, point


def street_lamps(
    elements: Iterable[OsmElement],
    streets: Sequence[Street],
    circle: BaseGeometry,
    placeable: Callable[[XY], bool],
    place: Callable[[XY, float], XY | None],
) -> list[list[float]]:
    tagged_lamps = tagged(elements, "highway", "street_lamp", circle)
    settled = (place(point, LAMP_SETBACK) for _, point in tagged_lamps)
    mapped = [point for point in settled if point]
    lamps = [[*rounded([point])[0], heading(toward_road(point, streets))] for point in mapped]
    lit = [
        street
        for street in streets
        if street.tags.get("lit") in LIT
        and not any(street.line.distance(Point(point)) <= MAPPED_LAMP_REACH for point in mapped)
    ]
    for line, ways in street_chains(lit):
        for k, point, direction in stations(line, LAMP_START, LAMP_SPACING):
            side = 1 if k % 2 == 0 else -1
            normal = right_of(direction)
            half = nearest_way(ways, point).width / 2
            spot = along(point, normal, side * (half + LAMP_SETBACK))
            crowded = any(math.dist(spot, lamp[:2]) < LAMP_MIN_GAP for lamp in lamps)
            if crowded or not placeable(spot) or not circle.contains(Point(spot)):
                continue
            lamps.append([*rounded([spot])[0], heading((-normal[0] * side, -normal[1] * side))])
    return lamps


def sign_record(point: XY, toward: XY, distance: float, street: Street, code: str) -> SignRecord:
    """A sign on the right of traffic driving `toward` the point, `distance` before it."""
    spot = along(point, toward, -distance, right_of(toward), street.width / 2 + SIGN_SETBACK)
    return [*rounded([spot])[0], heading((-toward[0], -toward[1])), code]


def numeric_speed(street: Street) -> int:
    value = street.tags.get("maxspeed", "")
    return int(value) if value.isdecimal() else 0


def junction_signs(
    junction_arms: Mapping[int, Sequence[Arm]], signalled: Container[int]
) -> Iterator[SignRecord]:
    for node, arms in junction_arms.items():
        point = arm_point(arms)
        top = max(street.rank for street, *_ in arms)
        fast = any(numeric_speed(street) >= TRAP_LIMIT for street, *_ in arms)
        for arm in arms:
            street, _, toward, step = arm
            if (
                node not in signalled
                and drives_toward(street, step)
                and top > min(s.rank for s, *_ in arms)
            ):
                if street.rank < top:
                    distance = give_way_distance(arms, arm) + 1
                    yield sign_record(point, toward, distance, street, "205")
                else:
                    distance = junction_reach(arms) + PRIORITY_SIGN_DISTANCE
                    yield sign_record(point, toward, distance, street, "306")
            if street.tags.get("maxspeed") == "30" and fast and allowed(street, step):
                leaving = (-toward[0], -toward[1])
                distance = -(junction_reach(arms) + ZONE_SIGN_DISTANCE)
                yield sign_record(point, leaving, distance, street, "274.1")


def thin_priority_signs(signs: Iterable[SignRecord]) -> list[SignRecord]:
    kept: list[SignRecord] = []
    for sign in signs:
        # A sign record holds x, z and heading as floats, then the code.
        repeated = sign[3] == "306" and any(
            other[3] == "306"
            and math.cos(cast(float, other[2]) - cast(float, sign[2])) > 0.7
            and math.dist(cast(XY, other[:2]), cast(XY, sign[:2])) < PRIORITY_SIGN_GAP
            for other in kept
        )
        if not repeated:
            kept.append(sign)
    return kept


def bus_stops(
    elements: Iterable[OsmElement],
    streets: Sequence[Street],
    circle: BaseGeometry,
    place: Callable[[XY, float], XY | None],
) -> tuple[list[dict[str, float | bool]], list[SignRecord]]:
    stops: list[dict[str, float | bool]]
    signs: list[SignRecord]
    stops, signs = [], []
    for item, mapped in tagged(elements, "highway", "bus_stop", circle):
        point = place(mapped, BUS_STOP_SETBACK)
        if point is None:
            continue
        tags = item["tags"]
        to_road = toward_road(point, streets)
        away = (-to_road[0], -to_road[1])
        record = {"x": 0, "z": 0, "heading": heading(away)}
        record["x"], record["z"] = rounded([point])[0]
        stops.append(record | {key: tags.get(key) == "yes" for key in ("shelter", "bench", "bin")})
        kerb = right_of(away)
        signs.append([*rounded([along(point, kerb, BUS_SIGN_OFFSET)])[0], heading(kerb), "224"])
    return stops, signs


def barriers(
    elements: Iterable[OsmElement], circle: BaseGeometry, kind: str, default_height: float
) -> Iterator[dict[str, float | list[list[float]]]]:
    """Mapped barrier=hedge or barrier=fence lines, clipped to the circle."""
    for item in elements:
        tags = item.get("tags", {})
        if item["type"] == "way" and tags.get("barrier") == kind and item.get("geometry"):
            height = metric_width(tags.get("height")) or default_height
            for part in line_parts(way_line(item["geometry"]).intersection(circle)):
                yield {"p": rounded(part.coords), "h": height}


def mapped_points(
    elements: Iterable[OsmElement], circle: BaseGeometry, key: str, value: str
) -> list[Pair]:
    """Mapped nodes with key=value in the circle (bollards and waste baskets are nodes)."""
    return [point for item, point in tagged(elements, key, value, circle) if item["type"] == "node"]


def point_props(
    elements: Iterable[OsmElement],
    circle: BaseGeometry,
    streets: Sequence[Street],
    place: Callable[[XY, float], XY | None],
    amenity: str,
) -> list[list[float]]:
    """Pack x, z and the heading toward the road for each kept amenity node."""
    return [
        [*rounded([spot])[0], heading(toward_road(spot, streets))]
        for point in mapped_points(elements, circle, "amenity", amenity)
        if (spot := place(point, POINT_PROP_SETBACK)) and circle.covers(Point(spot))
    ]


def parking_kind(street: Street, side: str) -> str | None:
    """Return the parking kind of one side, after the road-width rule of A-45."""
    forward, backward = directions(street.tags)
    return parking_sides(street.tags, street.width, two_way=forward and backward).get(side)


def parking_edge(
    point: Pair,
    normal: Pair,
    half_width: float,
    surface: BaseGeometry,
    *,
    bay: bool,
) -> float | None:
    """Find the near carriageway or bay edge, stopping at any intervening verge."""
    far = half_width + PARK_EDGE_SEARCH
    across = LineString([point, along(point, normal, far)])
    start = Point(point)
    section = min(line_parts(across.intersection(surface)), key=start.distance, default=None)
    if section is None or (not bay and section.distance(start) > BARRIER_CLEARANCE):
        return None
    reach = max(across.project(Point(end)) for end in section.coords)
    # A transect that ends inside the surface has not found its kerb.
    return reach if reach < far - BARRIER_CLEARANCE else None


def parking_footprint(x: float, z: float, angle: float) -> Polygon:
    forward = math.cos(angle), math.sin(angle)
    across = right_of(forward)
    return Polygon(
        [
            along((x, z), forward, length, across, width)
            for length, width in (
                (-PARK_HALF_LENGTH, -PARK_HALF_WIDTH),
                (PARK_HALF_LENGTH, -PARK_HALF_WIDTH),
                (PARK_HALF_LENGTH, PARK_HALF_WIDTH),
                (-PARK_HALF_LENGTH, PARK_HALF_WIDTH),
            )
        ]
    )


def parked_cars(
    streets: Iterable[Street],
    road: BaseGeometry,
    bays: BaseGeometry,
    allowed: BaseGeometry,
) -> list[list[float]]:
    """Fit parallel, staggered cars at the kerb, with clearance along the whole body."""
    cars: list[list[float]] = []
    prepare(allowed)
    for street in streets:
        for sign, side in ((1, "right"), (-1, "left")):
            kind = parking_kind(street, side)
            if kind is None:
                continue
            surface = bays if kind == "bay" else road
            start = PARK_START + (PARK_SPACING / 2 if sign < 0 else 0)
            if start + PARK_HALF_LENGTH > street.line.length:
                start = street.line.length / 2
            for _, point, direction in stations(street.line, start, PARK_SPACING):
                normal = right_of((direction[0] * sign, direction[1] * sign))
                reach = parking_edge(point, normal, street.width / 2, surface, bay=kind == "bay")
                if reach is None:
                    continue
                x, z = rounded([along(point, normal, reach - PARK_KERB_GAP)])[0]
                angle = heading((direction[0] * sign, direction[1] * sign))
                body = parking_footprint(x, z, angle)
                if (
                    surface.covers(body)
                    and allowed.covers(body)
                    and all(
                        math.dist((x, z), car[:2]) >= 2 * PARK_HALF_LENGTH + 0.5 for car in cars
                    )
                ):
                    cars.append([x, z, angle])
    return cars


def clear_of_lanes(cars: Iterable[list[float]], graph: Mapping[str, Any]) -> list[list[float]]:
    """Keep the parked cars that no traffic car on a lane of the road graph would drive into."""
    unit = float(graph["unit"])
    lines = [
        LineString(list(zip(points[0::2], points[1::2], strict=True)))
        for lane in graph["lanes"]
        if len(points := [value * unit for value in lane["p"]]) >= 4
    ]
    tree = STRtree(lines)
    return [
        car
        for car in cars
        if not any(
            lines[index].distance(Point(car[0], car[1])) < PARK_LANE_CLEARANCE
            for index in tree.query(Point(car[0], car[1]).buffer(PARK_LANE_CLEARANCE))
        )
    ]


def crossing_exclusion(item: Crossing) -> BaseGeometry:
    """Protect the full crossing, including an unmarked crossing or adjacent bay."""
    across = right_of(street_direction(item.street, item.index))
    reach = item.street.width / 2 + PARK_EDGE_SEARCH
    line = LineString([along(item.point, across, -reach), along(item.point, across, reach)])
    return line.buffer(CROSSING_HALF, cap_style="flat")


def detached_crossing_areas(
    elements: Iterable[OsmElement], linked: Container[int]
) -> Iterator[BaseGeometry]:
    """Crossings mapped separately from the driven way still reserve space for passage."""
    for item in elements:
        tags = item.get("tags", {})
        if (
            item["type"] == "node"
            and tags.get("highway") == "crossing"
            and item["id"] not in linked
        ):
            yield Point(element_point(item)).buffer(CROSSING_HALF + PARK_EDGE_SEARCH)
        if item["type"] == "way" and tags.get("cycleway") == "crossing" and item.get("geometry"):
            yield way_line(item["geometry"]).buffer(CROSSING_HALF)


def sign_code(value: str) -> str | None:
    """The drawable code of the first sign in a traffic_sign value, or None."""
    first = value.replace(",", ";").split(";")[0].strip()
    code = first.removeprefix("DE:").replace("[", "-").rstrip("]")
    return code if code in MAPPED_SIGN_CODES else None


def mapped_signs(
    elements: Iterable[OsmElement],
    streets: Sequence[Street],
    circle: BaseGeometry,
    placeable: Callable[[XY], bool],
    place: Callable[[XY, float], XY | None],
) -> Iterator[SignRecord]:
    """Signs mapped as traffic_sign nodes; traffic_sign on a way tags the way, not a post.

    A node on the carriageway (OSM puts it on the street) stands at the right kerb of the
    traffic it faces: along the line, or against it with direction=backward. A node beside
    the street faces the traffic on its side and moves like any mapped object.
    """
    for item in elements:
        tags = item.get("tags", {})
        code = sign_code(tags.get("traffic_sign", "")) if item["type"] == "node" else None
        if code is None or not streets:
            continue
        point = element_point(item)
        street = min(streets, key=lambda s: s.line.distance(Point(point)))
        foot, direction = pose_at(street.line, street.line.project(Point(point)))
        on_road = math.dist(point, foot) <= street.width / 2
        if on_road:
            sign = -1 if tags.get("direction") == "backward" else 1
        else:
            sign = (
                -1 if dot((point[0] - foot[0], point[1] - foot[1]), right_of(direction)) < 0 else 1
            )
        toward = (direction[0] * sign, direction[1] * sign)
        reach = street.width / 2 + SIGN_SETBACK
        spot = along(foot, right_of(toward), reach) if on_road else place(point, SIGN_SETBACK)
        if spot and placeable(spot) and circle.contains(Point(spot)):
            yield [*rounded([spot])[0], heading((-toward[0], -toward[1])), code]


def prefer_mapped(
    mapped: Sequence[SignRecord], generated: Iterable[SignRecord]
) -> list[SignRecord]:
    """Drop a generated sign where a mapped sign of the same code faces the same way close by."""
    return [
        sign
        for sign in generated
        # A sign record holds x, z and heading as floats, then the code.
        if not any(
            other[3] == sign[3]
            and math.cos(cast(float, other[2]) - cast(float, sign[2])) > 0.7
            and math.dist(cast(XY, other[:2]), cast(XY, sign[:2])) < MAPPED_SIGN_REACH
            for other in mapped
        )
    ]


def trap_gate(
    street: Street, sign: int, spawn: XY, clear: Callable[[XY, XY], bool]
) -> tuple[Pair, Pair, Pair] | None:
    """Return (point, travel direction, camera) of the first clear gate, or None."""
    middle = street.line.project(Point(spawn))
    for offset in TRAP_OFFSETS:
        gate = min(max(middle - sign * offset, 0), street.line.length)
        point, direction = pose_at(street.line, gate)
        toward = (direction[0] * sign, direction[1] * sign)
        camera = along(point, right_of(toward), street.width / 2 + CAMERA_SETBACK)
        if clear(point, camera):
            return point, toward, camera
    return None


def speed_traps(
    streets: Iterable[Street], spawn: XY, clear: Callable[[XY, XY], bool]
) -> tuple[list[dict[str, object]], list[SignRecord]]:
    """Choose one gate on Turnerstraße, then fill open slots with nearby 50 km/h main roads."""
    position = Point(spawn)
    designated: list[tuple[Street, str]]
    main: list[tuple[Street, str]]
    designated, main = [], []
    for street in sorted(streets, key=lambda item: item.line.distance(position)):
        name = unicodedata.normalize("NFC", street.tags.get("name", ""))
        if name == STREET:
            designated.append((street, name))
        elif street.kind in TRAP_CLASSES and numeric_speed(street) == TRAP_LIMIT:
            main.append((street, name))
    if main:
        reach = main[0][0].line.distance(position) + TRAP_SEARCH
        main = [(street, name) for street, name in main if street.line.distance(position) <= reach]

    traps: list[dict[str, object]]
    signs: list[SignRecord]
    main_directions: list[Pair]
    traps, signs, main_directions = [], [], []
    for street, name in designated + main:
        if name == STREET and traps:
            continue
        for sign in (1, -1):
            if len(traps) == MAX_TRAPS:
                return traps, signs
            found = allowed(street, sign) and trap_gate(street, sign, spawn, clear)
            if not found or any(dot(found[1], direction) > 0 for direction in main_directions):
                continue
            point, toward, camera = found
            x, z = rounded([point])[0]
            record: dict[str, object] = {
                "x": x,
                "z": z,
                "heading": heading(toward),
                "limit": TRAP_LIMIT,
                "reach": TRAP_REACH,
                "camera": rounded([camera])[0],
            }
            if name:
                record["street"] = name
            traps.append(record)
            # The game's threshold on Turnerstraße does not change its mapped 30 km/h limit.
            if name == STREET:
                break
            main_directions.append(toward)
            signs.append(
                sign_record(point, toward, LIMIT_SIGN_DISTANCE, street, f"274-{TRAP_LIMIT}")
            )
    return traps, signs


def roadside(
    point: XY, asphalt: BaseGeometry, edge: BaseGeometry, setback: float
) -> tuple[float, ...]:
    """Move a point to the nearest roadside, keeping its side of the edge."""
    original = Point(point)
    boundary = nearest_points(edge, original)[0]
    middle = boundary.coords[0]
    dx, dz = original.x - boundary.x, original.y - boundary.y
    if math.hypot(dx, dz) < 1e-8:
        # On the edge there is no offset vector. The offset boundary is on the outside
        # of every asphalt ring, including traffic islands and concave corners.
        offset = asphalt.buffer(setback).boundary
        return nearest_points(offset, original)[0].coords[0]
    direction = unit(dx, dz)
    if asphalt.intersects(original):
        direction = -direction[0], -direction[1]
    return along(middle, direction, setback)


def crossbar_clipper(roadway: BaseGeometry | None) -> Callable[[Marking], Iterator[Marking]]:
    """Return a paint clipper that reuses the inset roadway for each marking width."""

    @cache
    def safe_area(width: float) -> BaseGeometry:
        # clip asks for a safe area only when there is a roadway.
        return roadway.buffer(-(width / 2 + 0.01))  # type: ignore[union-attr]

    def clip(marking: Marking) -> Iterator[Marking]:
        if roadway is None:
            yield marking
            return
        # The end of a zebra bar is inside the road even though its stripes are long.
        safe = safe_area(min(marking["w"], BAR_WIDTH))
        for part in line_parts(LineString(marking["p"]).intersection(safe)):
            yield marking | {"p": rounded(part.coords)}

    return clip


def streetlife_layers(
    osm_path: Path,
    footprints: Iterable[BaseGeometry],
    spawn: XY,
    *,
    radius: float | None = None,
    crossing_paint: BaseGeometry | None = None,
    roadway: BaseGeometry | None = None,
    parking_area: BaseGeometry = EMPTY_PARKING,
    parking_exclusions: BaseGeometry = EMPTY_PARKING,
) -> tuple[dict[str, object], dict[Approach, float]]:
    """Return the street-life document and lane approach offsets for the stop lines.

    Footprints use EPSG:25832. Spawn, roadway and baked crossing paint use local (x, z).
    """
    elements: list[OsmElement] = json.loads(osm_path.read_text(encoding="utf-8"))["elements"]
    streets = sorted(read_streets(elements, radius), key=lambda street: street.identifier)
    circle = area_shape(radius)
    clip_placements = radius is None and not legacy_area()
    junction_arms = junctions(node_arms(streets), circle)
    crossings = list(read_crossings(elements, streets, circle))
    cuts = cut_zones(streets, junction_arms, crossings)
    signalled = signalled_junctions(crossings, junction_arms)
    footprint_list = list(footprints)
    buildings = STRtree(footprint_list)
    building_area = union_all(
        [affine_transform(shape, (1, 0, 0, -1, -E, N)) for shape in footprint_list]
    )

    def blocked(point: XY) -> bool:
        spot = Point(E + point[0], N - point[1])
        return buildings.query(spot, predicate="dwithin", distance=CLEARANCE).size > 0

    bands = (
        unary_union([street.line.buffer(street.width / 2) for street in streets])
        if roadway is None
        else roadway.buffer(0.01)
    )
    prepare(bands)
    edge = None if roadway is None else roadway.boundary

    def placeable(point: XY) -> bool:
        """Poles, signs and mapped objects stand off every carriageway and building."""
        spot = Point(point)
        return (
            (not clip_placements or circle.covers(spot))
            and not blocked(point)
            and not bands.intersects(spot)
        )

    def place(point: XY, setback: float) -> XY | None:
        if roadway is None:
            return settle(point, streets, blocked, placeable, setback)
        if blocked(point):
            return None
        if placeable(point):
            return point
        # With a roadway there is an edge.
        if edge.distance(Point(point)) > MAX_SHIFT:  # type: ignore[union-attr]
            return None
        # With a roadway there is an edge, so roadside gets one.
        spot = roadside(point, roadway, edge, setback)  # type: ignore[arg-type]
        return spot if math.dist(point, spot) <= MAX_SHIFT + setback and placeable(spot) else None

    pole_positions: list[Pair] = []

    def place_light(light: Light) -> Light | None:
        point: tuple[float, ...] = light["x"], light["z"]
        # With a roadway there is an edge.
        if light["kind"] == "car" and roadway is not None and not edge.is_empty:  # type: ignore[union-attr]
            # With a roadway there is an edge, so roadside gets one.
            point = roadside(point, roadway, edge, SIGNAL_SETBACK)  # type: ignore[arg-type]
        x, z = rounded([point])[0]
        if placeable((x, z)) and all(
            math.dist((x, z), other) >= SIGNAL_POLE_GAP for other in pole_positions
        ):
            pole_positions.append((x, z))
            return light | {"x": x, "z": z}
        return None

    clip_bar = crossbar_clipper(roadway)
    lights, stop_lines, signal_stops, approaches = traffic_lights(
        crossings, junction_arms, signalled, place_light, clip_bar, roadway
    )
    marking_area = (
        circle if roadway is None else circle.intersection(roadway.buffer(-LINE_WIDTH / 2))
    )
    markings = [item for street in streets for item in street_lines(street, cuts, marking_area)]
    markings += [
        part
        for bar in [
            *give_way_lines(junction_arms, signalled),
            *crossing_lines(crossings, crossing_paint),
        ]
        for part in clip_bar(bar)
    ] + stop_lines
    stops, stop_signs = bus_stops(elements, streets, circle, place)
    nodes = [Point(arm_point(arms)) for arms in junction_arms.values()]

    def clear(gate: XY, camera: XY) -> bool:
        inside = circle.contains(Point(gate)) and circle.contains(Point(camera))
        near_stop = any(math.dist(camera, (s["x"], s["z"])) < TRAP_STOP_GAP for s in stops)
        near_node = any(node.distance(Point(gate)) < TRAP_JUNCTION_GAP for node in nodes)
        return (
            inside
            and not (blocked(camera) or near_stop or near_node)
            and (roadway is None or not bands.intersects(Point(camera)))
        )

    traps, trap_signs = speed_traps(streets, spawn, clear)
    mapped = list(mapped_signs(elements, streets, circle, placeable, place))
    generated = [
        *thin_priority_signs(junction_signs(junction_arms, signalled)),
        *stop_signs,
        *trap_signs,
    ]
    signs: list[SignRecord] = []
    for sign in generated:
        # A sign record starts with its x and z.
        point = cast(list[float], sign[:2])
        spot = (
            point
            if roadway is None and placeable(point)
            else (place(point, SIGN_SETBACK) if roadway is not None else None)
        )
        if spot is not None and circle.contains(Point(spot)):
            signs.append([*rounded([spot])[0], *sign[2:]])
    bins = mapped_points(elements, circle, "amenity", "waste_basket")

    def barrier_area(width: float) -> BaseGeometry:
        blocked_area = union_all([bands if roadway is None else roadway, building_area])
        return circle.difference(blocked_area.buffer(width / 2 + BARRIER_CLEARANCE))

    parking_allowed = circle.difference(
        union_all(
            [
                building_area.buffer(BARRIER_CLEARANCE),
                cuts,
                parking_exclusions,
                Point(spawn).buffer(PARK_SPAWN_GAP),
                *(crossing_exclusion(item) for item in crossings),
                *detached_crossing_areas(elements, {item.node for item in crossings}),
            ]
        )
    )
    return {
        "markings": markings,
        "manholes": manholes(streets, cuts, circle),
        "signals": lights,
        "signalNodes": sorted({node for node, *_ in signal_stops}),
        "signalApproaches": [list(record) for record in approaches],
        "lamps": street_lamps(elements, streets, circle, placeable, place),
        "signs": mapped + prefer_mapped(mapped, signs),
        "busStops": stops,
        "hedges": list(barriers(elements, barrier_area(HEDGE_WIDTH), "hedge", HEDGE_HEIGHT)),
        "fences": list(barriers(elements, barrier_area(FENCE_WIDTH), "fence", FENCE_HEIGHT)),
        "bollards": rounded(
            spot
            for point in mapped_points(elements, circle, "barrier", "bollard")
            if (spot := place(point, BOLLARD_SETBACK))
        ),
        "bins": rounded(spot for point in bins if (spot := place(point, BIN_SETBACK))),
        "benches": rounded(
            spot
            for point in mapped_points(elements, circle, "amenity", "bench")
            if (spot := place(point, BENCH_SETBACK))
        ),
        "bikeStands": point_props(elements, circle, streets, place, "bicycle_parking"),
        "postBoxes": point_props(elements, circle, streets, place, "post_box"),
        "parkedCars": parked_cars(
            streets, bands if roadway is None else roadway, parking_area, parking_allowed
        ),
        "speedTraps": traps,
    }, signal_stops


def build_streetlife(
    osm_path: Path,
    footprints: Iterable[BaseGeometry],
    spawn: XY,
    *,
    radius: float | None = None,
    crossing_paint: BaseGeometry | None = None,
    roadway: BaseGeometry | None = None,
    parking_area: BaseGeometry = EMPTY_PARKING,
    parking_exclusions: BaseGeometry = EMPTY_PARKING,
) -> dict[str, object]:
    """Return the street-life document."""
    return streetlife_layers(
        osm_path,
        footprints,
        spawn,
        radius=radius,
        crossing_paint=crossing_paint,
        roadway=roadway,
        parking_area=parking_area,
        parking_exclusions=parking_exclusions,
    )[0]


def encode(document: Mapping[str, object]) -> bytes:
    """Return the compact UTF-8 JSON of streetlife.json."""
    return json.dumps(document, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode(
        "utf-8"
    )
