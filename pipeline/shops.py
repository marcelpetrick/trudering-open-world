# SPDX-License-Identifier: GPL-3.0-or-later
"""Real shops, car repair shops and schools for the missions (REQ-050).

Usage: python -m pipeline shops --raw RAW --out WORLD
It reads RAW/osm.json and the shipped files of WORLD, writes WORLD/shops.json and lists that file
in WORLD/manifest.json. No other file changes. The full build makes the same bytes.

Positions are in the local frame (x east, z south, metres). A sign heading is in radians from
local +X toward +Z, as in streetlife.json, and points away from the wall.
"""

import json
import math
import struct
import unicodedata
from collections import defaultdict
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path
from typing import Any, NamedTuple, TypedDict

import numpy as np
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import nearest_points

from . import area_shape, inside_area
from .osm import LonLat, OsmElement, way_line
from .roadgraph import NO_ACCESS, WALK
from .trees import TREE_FIELDS
from .world_files import MANIFEST, manifest_bytes, renew_checks, unpacked

FORMAT = 1
FILENAME = "shops.json"
# The shipped files that the visit points must fit, by their key in the manifest.
SOURCES = ("collision", "roadgraph", "streetlife", "trees")
KINDS = ("bakery", "supermarket", "pharmacy", "car_repair", "school")
SHOP_KINDS = {"bakery", "supermarket", "car_repair"}
AMENITY_KINDS = {"pharmacy", "school"}

# A place this far (m) from every footprint has no wall for its sign.
HOUSE_REACH = 10
# Walls farther than this from the place are another side of a big building.
WALL_REACH = 15
# A sign needs a wall at least this long, and stays this far from its ends.
MIN_WALL = 1.5
SIGN_INSET = 0.75
# The wall is open where a point this far in front of it lies in no other building.
WALL_GAP = 0.3
# A sidewalk this close to a sign comes before the ones farther away. For a workshop, a lane this
# close comes before every sidewalk.
NEAR = 15
# The visit point lies at most this far from the sign, within 60 degrees of the wall's front.
VISIT_REACH = 40
# A hand-made school may stand farther back behind its school yard.
SCHOOL_REACH = 60
FRONT = 0.5
# Candidates stand this far apart along sidewalks and lanes.
VISIT_STEP = 1
# Free space around a visit point: the walker has a radius of 0.3 m, a tree trunk 0.25 m.
CLEARANCE = 0.6
# A parked car takes this radius around its centre.
PARKED_RADIUS = 2.5
# A car on a lane this close can serve the visit point.
LANE_REACH = 8
# A sidewalk point stays this far from the middle of a lane: half a car (0.9 m), the walker (0.3 m)
# and 0.3 m to spare.
LANE_GAP = 1.5
# Walker and car stop at the rim of the area, so visit points keep away from it.
AREA_MARGIN = 5

XY = tuple[float, float]


class HandMade(NamedTuple):
    """A place that the map does not name: its name and a point in front of its street wall."""

    name: str
    front: XY


# The map has the first two schools as buildings without a name, so the names stand here by hand.
# The front is chosen by hand too: these buildings are large, and the wall nearest to their centre
# faces a yard or another school building.
SCHOOLS: dict[str, HandMade] = {
    # The main building. This gable faces the gate at Turnerstraße.
    "way/27597492": HandMade("Turnerschule", (-34, -54)),
    # Tagged school=elementary, 64 m from the centre of the second circle (A-46). This corner
    # faces Markgrafenstraße.
    "way/24889597": HandMade("Markgrafenschule", (-1455.5, 426.5)),
    # The primary school at Feldbergstraße 85 (REQ-069). This gable faces the street.
    "node/2661592964": HandMade("Feldbergschule", (-1969, -517)),
}


class SignSpot(TypedDict):
    x: float
    z: float
    heading: float


class Spot(TypedDict):
    x: float
    z: float


class Place(TypedDict):
    """One place of shops.json."""

    id: str
    kind: str
    name: str
    x: float
    z: float
    sign: SignSpot
    visit: Spot


class LeftOut(NamedTuple):
    identifier: str
    kind: str
    name: str
    reason: str


def place_kind(tags: Mapping[str, str]) -> str | None:
    """The kind of a mapped place, or None for everything the missions do not use."""
    shop = tags.get("shop", "")
    if shop in SHOP_KINDS:
        return shop
    if shop == "car" and "repair" in tags.get("service", "").split(";"):
        return "car_repair"
    amenity = tags.get("amenity", "")
    if amenity in AMENITY_KINDS:
        return amenity
    return "school" if tags.get("building") == "school" else None


def centre(item: OsmElement) -> XY | None:
    """The position of a node, or the centre of a way."""
    points: list[LonLat] = item.get("geometry", [])
    if item["type"] == "node":
        points = [{"lon": item["lon"], "lat": item["lat"]}]
    if not points:
        return None
    # way_line needs two points; a doubled single point keeps its place.
    middle = way_line([*points, points[-1]]).convex_hull.centroid
    return middle.x, middle.y


def rings(data: bytes) -> Iterator[Polygon]:
    """The outer rings of collision.bin as polygons. Courtyards count as part of the house."""
    [count] = struct.unpack_from("<I", data)
    offset = 4
    for _ in range(count):
        [size] = struct.unpack_from("<H", data, offset)
        ring = Polygon(np.frombuffer(data, "<f4", size * 2, offset + 2).reshape(-1, 2).tolist())
        offset += 2 + size * 8
        if ring.exterior.is_ccw:
            yield ring


def lane_lines(graph: Mapping[str, Any]) -> list[LineString]:
    unit = graph["unit"]
    return [
        LineString([(x * unit, z * unit) for x, z in zip(p[::2], p[1::2], strict=True)])
        for p in (lane["p"] for lane in graph["lanes"])
    ]


def is_sidewalk(tags: Mapping[str, str]) -> bool:
    """True for a mapped path or footway at street level that is open to walkers.

    The walking graph leaves out highway=path, which is how the sidewalks of the main road are
    mapped.
    """
    return (
        tags.get("highway") in {"footway", "path"}
        and "crossing" not in {tags.get("footway"), tags.get("path")}
        and not {tags.get("access"), tags.get("foot")} & NO_ACCESS
        and all(tags.get(key, "no") == "no" for key in ("area", "bridge", "indoor", "tunnel"))
        and tags.get("layer", "0") == "0"
    )


def mapped_sidewalks(elements: Iterable[OsmElement]) -> list[LineString]:
    return [
        way_line(item["geometry"])
        for item in elements
        if is_sidewalk(item.get("tags", {})) and len(item.get("geometry", [])) > 1
    ]


def street_sidewalks(elements: Iterable[OsmElement]) -> list[LineString]:
    """The mapped sidewalks that belong to a street; the game draws them as pavement."""
    return mapped_sidewalks(
        item
        for item in elements
        if "sidewalk" in {item.get("tags", {}).get(key) for key in ("footway", "path")}
    )


def walk_lines(graph: Mapping[str, Any]) -> list[LineString]:
    """The paths of the walking graph without its crossings, which lie on the lanes."""
    unit, xz, edges = graph["unit"], graph["walk"]["xz"], graph["walk"]["e"]

    def vertex(i: int) -> XY:
        return xz[2 * i] * unit, xz[2 * i + 1] * unit

    return [
        LineString([vertex(a), vertex(b)])
        for a, b, kind in zip(edges[::3], edges[1::3], edges[2::3], strict=True)
        if kind == WALK
    ]


def connected_lanes(graph: Mapping[str, Any], first: int) -> set[int]:
    """The lanes that share a street network with a lane, in either driving direction.

    The player may turn round anywhere, so a one-way street does not cut a place off.
    """
    links: defaultdict[int, set[int]] = defaultdict(set)
    for index, lane in enumerate(graph["lanes"]):
        for other in lane["next"]:
            links[index].add(other)
            links[other].add(index)
    found, todo = {first}, [first]
    while todo:
        new = links[todo.pop()] - found
        found |= new
        todo.extend(new)
    return found


def post_points(life: Mapping[str, Any]) -> Iterator[Point]:
    """Lamps, signs, lights and other street furniture that a walker bumps into."""
    for key in ("lamps", "signs", "bollards", "bins", "benches", "bikeStands", "postBoxes"):
        yield from (Point(item[:2]) for item in life[key])
    # The sports ground (sports.py); a small test world has none.
    for key in ("goals", "floodlights", "hoops", "tables"):
        yield from (Point(item[:2]) for item in life.get(key, []))
    for key in ("signals", "busStops"):
        yield from (Point(item["x"], item["z"]) for item in life[key])


@dataclass
class Town:
    """What stands around the places: houses, barriers, street furniture and streets."""

    houses: STRtree
    barriers: STRtree
    yards: STRtree
    obstacles: STRtree
    lanes: STRtree
    sidewalks: STRtree
    pavements: STRtree
    area: BaseGeometry

    def house_near(self, x: float, z: float) -> Polygon | None:
        """The footprint that holds the place, or the nearest one within reach."""
        spot = Point(x, z)
        near = self.houses.query(spot, predicate="dwithin", distance=HOUSE_REACH)
        shapes = [self.houses.geometries[i] for i in sorted(near)]
        return min(shapes, key=spot.distance, default=None)

    def free(self, point: XY) -> bool:
        """True where a walker can stand: in the area, off houses, yards and obstacles."""
        spot = Point(point)
        return (
            self.area.covers(spot)
            and not self.houses.query(spot, predicate="dwithin", distance=CLEARANCE).size
            and not self.obstacles.query(spot, predicate="dwithin", distance=CLEARANCE).size
            and not self.yards.query(spot, predicate="within").size
        )

    def beside_lane(self, point: XY) -> bool:
        """True with a lane in reach and no house, fence or hedge between."""
        spot = Point(point)
        near = self.lanes.query(spot, predicate="dwithin", distance=LANE_REACH)
        links = [LineString(nearest_points(spot, self.lanes.geometries[i])) for i in near]
        return any(
            not self.houses.query(link, predicate="intersects").size
            and not self.barriers.query(link, predicate="intersects").size
            for link in links
        )

    def in_lane(self, point: XY) -> bool:
        """True where a passing car would touch a walker."""
        near = self.lanes.query(Point(point), predicate="dwithin", distance=LANE_GAP)
        return bool(near.size)

    def visit_point(self, sign: XY, normal: XY, lines: STRtree, reach: float) -> XY | None:
        """The nearest free point on the lines in front of the wall that a car can reach."""
        start = sign[0] + normal[0] * WALL_GAP, sign[1] + normal[1] * WALL_GAP
        for point in candidates(sign, lines, reach):
            dx, dz = point[0] - sign[0], point[1] - sign[1]
            if (
                dx * normal[0] + dz * normal[1] >= FRONT * math.hypot(dx, dz)
                and self.free(point)
                and (lines is self.lanes or not self.in_lane(point))
                and self.beside_lane(point)
                and not self.houses.query(LineString([start, point]), predicate="intersects").size
            ):
                return point
        return None


def candidates(sign: XY, lines: STRtree, reach: float) -> list[XY]:
    """Points along the lines within reach of the sign, the nearest first."""
    points = {
        (round(x, 2), round(z, 2))
        for i in lines.query(Point(sign), predicate="dwithin", distance=reach)
        for x, z in lines.geometries[i].segmentize(VISIT_STEP).coords
    }
    return sorted(
        (point for point in points if math.dist(point, sign) <= reach),
        key=lambda point: (math.dist(point, sign), point),
    )


def town(elements: Sequence[OsmElement], files: Mapping[str, bytes], start: XY) -> Town:
    """Read the map and the shipped files. Only lanes with a link to the start position count."""
    graph, life = json.loads(files["roadgraph"]), json.loads(files["streetlife"])
    lanes = lane_lines(graph)
    home = min(range(len(lanes)), key=lambda i: lanes[i].distance(Point(start)))
    connected = [lanes[i] for i in sorted(connected_lanes(graph, home))]
    barriers = [item["p"] for item in [*life["fences"], *life["hedges"]]]
    trees = np.frombuffer(files["trees"], TREE_FIELDS)
    trunks = [Point(x / 10, z / 10) for x, z in zip(trees["x"], trees["z"], strict=True)]
    parked = [Point(item[:2]).buffer(PARKED_RADIUS - CLEARANCE) for item in life["parkedCars"]]
    fences = [LineString(points) for points in barriers]
    return Town(
        houses=STRtree(list(rings(files["collision"]))),
        barriers=STRtree(fences),
        yards=STRtree([Polygon(fence) for fence in fences if fence.is_ring]),
        obstacles=STRtree([*fences, *trunks, *post_points(life), *parked]),
        lanes=STRtree(connected),
        sidewalks=STRtree([*walk_lines(graph), *mapped_sidewalks(elements)]),
        pavements=STRtree(street_sidewalks(elements)),
        area=area_shape(margin=-AREA_MARGIN),
    )


class Search(NamedTuple):
    """One step of the search: the lines to stand on, and the farthest distance from the sign."""

    lines: STRtree
    reach: float


def searches(around: Town, kind: str, reach: float) -> list[Search]:
    """The steps of the search for a visit point, the best kind of point first."""
    near, far = Search(around.sidewalks, NEAR), Search(around.sidewalks, reach)
    lane = Search(around.lanes, reach)
    if kind == "car_repair":
        # Only a car uses the point of a workshop, so it lies on the lane in front of the sign.
        return [Search(around.lanes, NEAR), near, far, lane]
    if kind == "school":
        return [near, far, lane]
    # Far from a shop a path may cross a yard, where the game draws no pavement.
    return [near, Search(around.pavements, reach), far, lane]


def walls(house: Polygon, x: float, z: float) -> Iterator[tuple[XY, XY]]:
    """The sign spot and outward direction of each long enough wall, the nearest wall first."""
    found: list[tuple[float, XY, XY]] = []
    for (ax, az), (bx, bz) in pairwise(house.exterior.coords):
        length = math.dist((ax, az), (bx, bz))
        if length < MIN_WALL:
            continue
        ux, uz = (bx - ax) / length, (bz - az) / length
        along = min(max((x - ax) * ux + (z - az) * uz, SIGN_INSET), length - SIGN_INSET)
        sign = ax + ux * along, az + uz * along
        found.append((math.dist(sign, (x, z)), sign, (uz, -ux)))
    yield from ((sign, normal) for far, sign, normal in sorted(found) if far <= WALL_REACH)


def named(item: OsmElement) -> str:
    """The name on the map as normalized plain text; empty without one."""
    name = item.get("tags", {}).get("name", "")
    return " ".join(unicodedata.normalize("NFC", name).split())


def fit(
    place: XY, around: Town, kind: str, *, by_hand: bool = False
) -> tuple[SignSpot, Spot] | str:
    """The sign and the visit point of a place, or the reason why it has none.

    Within NEAR metres the nearest wall with a visit point keeps the sign, so the sign stays at
    the shop and not at its neighbour in the same building. Farther away the wall with the
    shortest way wins. A point by hand names its wall, so no other wall counts.
    """
    house = around.house_near(*place)
    if house is None:
        return f"no building within {HOUSE_REACH} m"
    reach = SCHOOL_REACH if by_hand else VISIT_REACH
    sides = list(walls(house, *place))[: 1 if by_hand else None]
    for lines, far in searches(around, kind, reach):
        hits = (
            (sign, normal, visit)
            for sign, normal in sides
            if (visit := around.visit_point(sign, normal, lines, far)) is not None
        )
        # At the same distance min keeps the first hit, which is the nearer wall.
        hit = (
            next(hits, None)
            if far == NEAR
            else min(hits, key=lambda found: math.dist(found[0], found[2]), default=None)
        )
        if hit is not None:
            sign, normal, visit = hit
            # Adding 0 turns -0.0 into 0.0, so a wall that faces west always gets +pi.
            heading = round(math.atan2(normal[1] + 0, normal[0] + 0), 4)
            x, z = round(sign[0], 2), round(sign[1], 2)
            return {"x": x, "z": z, "heading": heading}, {"x": visit[0], "z": visit[1]}
    return f"no free point beside a lane within {reach} m in front of a wall"


def check_schools(places: Iterable[Place], left_out: Iterable[LeftOut]) -> None:
    """Stop with a clear error when a map update loses the building of a hand-made school."""
    found = {place["id"] for place in places}
    reasons = {item.identifier: item.reason for item in left_out}
    for identifier, school in SCHOOLS.items():
        if identifier not in found:
            reason = reasons.get(identifier, "the map has no school with this ID in the area")
            raise ValueError(
                f"{school.name} ({identifier}): {reason}. "
                "Check SCHOOLS in pipeline/shops.py against the map."
            )


def build_shops(
    elements: Sequence[OsmElement], files: Mapping[str, bytes], start: XY
) -> tuple[bytes, list[Place], list[LeftOut]]:
    """The bytes of shops.json, its places and the mapped places that it leaves out.

    `files` holds the unpacked bytes of SOURCES. `start` is the start position of the player.
    A map without one of the SCHOOLS raises a ValueError.
    """
    around = town(elements, files, start)
    places: list[Place] = []
    left_out: list[LeftOut] = []
    for item in elements:
        kind = place_kind(item.get("tags", {}))
        spot = centre(item) if kind else None
        if kind is None or spot is None or not inside_area(*spot):
            continue
        identifier, name = f"{item['type']}/{item['id']}", named(item)
        found: tuple[SignSpot, Spot] | str = "no name on the map"
        if school := SCHOOLS.get(identifier):
            name = school.name
            found = fit(school.front, around, kind, by_hand=True)
        elif name:
            found = fit(spot, around, kind)
        if isinstance(found, str):
            left_out.append(LeftOut(identifier, kind, name, found))
            continue
        sign, visit = found
        x, z = round(spot[0], 2), round(spot[1], 2)
        places.append(
            {
                "id": identifier,
                "kind": kind,
                "name": name,
                "x": x,
                "z": z,
                "sign": sign,
                "visit": visit,
            }
        )
    check_schools(places, left_out)
    places.sort(key=lambda place: (KINDS.index(place["kind"]), place["id"]))
    text = json.dumps(
        {"format": FORMAT, "places": places},
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )
    return text.encode("utf-8"), places, left_out


def report(places: Sequence[Place], left_out: Sequence[LeftOut]) -> str:
    """The number of places per kind, then one line per place that was left out."""
    counts = ", ".join(f"{kind} {sum(place['kind'] == kind for place in places)}" for kind in KINDS)
    lines = [f"Places for missions: {counts}; {len(left_out)} left out"]
    lines += [
        f"  left out: {item.kind} {item.identifier} {item.name or '(unnamed)'}: {item.reason}"
        for item in left_out
    ]
    return "\n".join(lines)


def update_world(raw: Path, world: Path) -> str:
    """Write shops.json into a built world, list it in the manifest and return the report."""
    path = world / MANIFEST
    manifest = json.loads(path.read_text(encoding="utf-8"))
    names = {key: manifest["files"][key] for key in SOURCES}
    files = {key: unpacked(name, (world / name).read_bytes()) for key, name in names.items()}
    elements = json.loads((raw / "osm.json").read_text(encoding="utf-8"))["elements"]
    x, _, z, _ = manifest["spawn"]["player"]
    data, places, left_out = build_shops(elements, files, (x, z))
    manifest["files"]["shops"] = FILENAME
    (world / FILENAME).write_bytes(data)
    renew_checks(manifest, world, FILENAME)
    path.write_bytes(manifest_bytes(manifest))
    return f"{FILENAME}: {len(data):,} bytes\n{report(places, left_out)}"
