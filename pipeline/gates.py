# SPDX-License-Identifier: GPL-3.0-or-later
"""The open gates in the mapped fences and hedges, and the look of a fence (CR-09).

It works on the finished records of streetlife.json. An opening goes into the record as `gates`; the
record is never divided, because its first point chooses its look and its place in the list its
number. src/street/barriers.ts draws the openings and their leaves.

Positions are in the local frame (x east, z south, metres).
"""

from collections.abc import Collection, Iterable, Mapping, Sequence
from typing import Any, NamedTuple

import shapely
from shapely import STRtree
from shapely.geometry import LineString, Point
from shapely.geometry.base import BaseGeometry

from .osm import OsmElement, way_line
from .roadwidth import metric_width, road_class
from .streetlife import RANKS

GATE_KINDS = {"gate", "lift_gate", "entrance"}
# A record lies on its mapped line; its points are rounded to the centimetre.
ON_LINE = 0.02
# A gate this near (m) stands in the line. One farther away stands in a gap that the map has.
IN_LINE = 0.5
# A way this near (m) to a gate goes through that gate.
AT_GATE = 2.0
# Without a mapped width: the car of 1.8 m and 0.6 m on each side.
OPENING = 3.0
LOOKS = {
    "wire": "mesh",
    "chain_link": "mesh",
    "paling": "pickets",
    "wood": "pickets",
    "slatted": "boards",
    "metal": "bars",
    "railing": "bars",
    "bars": "bars",
}

# The middle along the line, the width, and the side of the open leaves (left 1, right -1, none 0).
Opening = tuple[float, float, int]


class Gate(NamedTuple):
    identifier: int
    place: Point
    width: float
    locked: bool


class Way(NamedTuple):
    line: LineString
    layer: str


def fence_look(tags: Mapping[str, str]) -> str | None:
    """How a fence looks by its map tags; None lets its place choose."""
    return LOOKS.get(tags.get("fence_type", ""))


def layer_of(tags: Mapping[str, str]) -> str:
    """The level of a way: one in a tunnel or on a bridge does not cross a fence on the ground."""
    levels = {"tunnel": "-1", "bridge": "1"}
    default = next((n for key, n in levels.items() if tags.get(key, "no") != "no"), "0")
    return tags.get("layer", default)


def mapped_ways(
    records: Sequence[Mapping[str, Any]],
    kind: str,
    elements: Iterable[OsmElement],
    skip: Collection[int] = (),
) -> list[OsmElement | None]:
    """The way with barrier=`kind` on which each record lies; of two ways the lower number."""
    ways = sorted(
        (
            item
            for item in elements
            if item["type"] == "way"
            and item.get("tags", {}).get("barrier") == kind
            and item.get("geometry")
            and item["id"] not in skip
        ),
        key=lambda item: item["id"],
    )
    lines = [way_line(item["geometry"]) for item in ways]
    tree = STRtree(lines)

    def way_of(points: Sequence[Sequence[float]]) -> OsmElement | None:
        near = tree.query(LineString(points), predicate="dwithin", distance=ON_LINE)
        on = [k for k in near if all(lines[k].distance(Point(p)) <= ON_LINE for p in points)]
        return ways[min(on)] if on else None

    return [way_of(record["p"]) for record in records]


class Surroundings:
    """The gates, ways and streets of the map."""

    def __init__(self, elements: Iterable[OsmElement]) -> None:
        self.gates: list[Gate] = []
        self.ways: list[Way] = []
        streets: list[LineString] = []
        for item in elements:
            tags = item.get("tags", {})
            if item["type"] == "node" and tags.get("barrier") in GATE_KINDS:
                place = way_line([{"lon": item["lon"], "lat": item["lat"]}] * 2).coords[0]
                width = metric_width(tags.get("maxwidth:physical")) or metric_width(
                    tags.get("width")
                )
                locked = tags.get("locked") == "yes"
                self.gates.append(Gate(item["id"], Point(place), width or OPENING, locked))
            elif item["type"] == "way" and "highway" in tags and item.get("geometry"):
                line = way_line(item["geometry"])
                self.ways.append(Way(line, layer_of(tags)))
                if road_class(tags["highway"]) in RANKS:
                    streets.append(line)
        self.streets = streets
        self.gate_tree = STRtree([gate.place for gate in self.gates])
        self.way_tree = STRtree([way.line for way in self.ways])
        self.street_tree = STRtree(streets)

    def gates_near(self, line: LineString) -> list[Gate]:
        found = self.gate_tree.query(line, predicate="dwithin", distance=AT_GATE)
        return [self.gates[k] for k in sorted(found)]

    def crossings(self, line: LineString, layer: str) -> list[Point]:
        """Where ways of the same level meet the line, also with their end."""
        found: list[Point] = []
        for k in sorted(self.way_tree.query(line, predicate="dwithin", distance=ON_LINE)):
            way = self.ways[k]
            if way.layer != layer:
                continue
            meeting = line.intersection(way.line)
            if meeting.is_empty:
                meeting = Point(shapely.shortest_line(line, way.line).coords[0])
            found += [part.centroid for part in shapely.get_parts(meeting)]
        return found

    def leaf_side(self, line: LineString, along: float, width: float) -> int:
        """The side of the line away from the nearest street."""
        nearest = self.street_tree.nearest(line.interpolate(along))
        if nearest is None:
            return 1
        ends = max(0, along - width / 2), min(line.length, along + width / 2)
        a, b = (line.interpolate(end) for end in ends)
        gate = line.interpolate(along)
        _, street = shapely.shortest_line(gate, self.streets[nearest]).coords
        # The left of the way from a to b is the north of a way to the east.
        left = (b.y - a.y) * (street[0] - gate.x) - (b.x - a.x) * (street[1] - gate.y)
        return -1 if left > 0 else 1


def openings(
    line: LineString, kind: str, layer: str, around: Surroundings, hung: set[int]
) -> list[Opening]:
    """The openings of one record. `hung` holds the gates that have their leaves."""
    gates = around.gates_near(line)
    found: list[Opening] = []
    for gate in gates:
        if gate.locked or line.distance(gate.place) > IN_LINE:
            continue
        along = line.project(gate.place)
        # Where two fences meet at a gate, only the first gets the leaves.
        bare = kind == "hedge" or gate.identifier in hung
        found.append((along, gate.width, 0 if bare else around.leaf_side(line, along, gate.width)))
        hung.add(gate.identifier)
    taken = [gate.place for gate in gates]
    for place in around.crossings(line, layer):
        if all(place.distance(other) > AT_GATE for other in taken):
            found.append((line.project(place), OPENING, 0))
            taken.append(place)
    if line.is_ring:
        # A gate at the first point also opens the other end of the line.
        found += [
            (along + turn * line.length, width, 0)
            for along, width, _ in found
            for turn in (1, -1)
            if -width / 2 < along + turn * line.length < line.length + width / 2
        ]
    return sorted((round(along, 2) + 0.0, width, side) for along, width, side in found)


def with_gates(
    records: Sequence[Mapping[str, Any]],
    kind: str,
    elements: Sequence[OsmElement],
    skip: Collection[int] = (),
) -> list[dict[str, Any]]:
    """The fences or hedges with the openings and the look that the map gives them.

    `kind` is "fence" or "hedge". A record on no mapped line stays as it is, and so does one on a
    way in `skip`. A second run gives the same records.
    """
    around = Surroundings(elements)
    hung: set[int] = set()
    result: list[dict[str, Any]] = []
    for record, way in zip(records, mapped_ways(records, kind, elements, skip), strict=True):
        if way is None:
            result.append(dict(record))
            continue
        tags = way["tags"]
        fresh = {key: value for key, value in record.items() if key not in {"gates", "look"}}
        if kind == "fence" and (look := fence_look(tags)):
            fresh["look"] = look
        line = LineString(record["p"])
        if found := openings(line, kind, layer_of(tags), around, hung):
            fresh["gates"] = [list(opening) for opening in found]
        result.append(fresh)
    return result


def passage(line: LineString, along: float, width: float) -> BaseGeometry:
    """The ground in front of and behind an opening, as wide as the opening itself."""
    ends = max(0, along - width / 2), min(line.length, along + width / 2)
    a, b = (line.interpolate(end) for end in ends)
    ux, uz = (b.x - a.x) / a.distance(b), (b.y - a.y) / a.distance(b)
    # At an end of the line the opening goes on straight.
    before, behind = ends[0] - (along - width / 2), along + width / 2 - ends[1]
    posts = [
        (a.x - ux * before, a.y - uz * before),
        (b.x + ux * behind, b.y + uz * behind),
    ]
    return LineString(posts).buffer(AT_GATE, cap_style="flat")


def trim_hedges(
    hedges: Sequence[Mapping[str, Any]], fences: Sequence[Mapping[str, Any]]
) -> list[dict[str, Any]]:
    """The hedges with openings where they stand in the way through an open gate of a fence.

    The points of a hedge stay, so its look and its number do, too.
    """
    ways = [
        passage(LineString(fence["p"]), along, width)
        for fence in fences
        for along, width, _ in fence.get("gates", [])
    ]
    tree = STRtree(ways)
    result: list[dict[str, Any]] = []
    for hedge in hedges:
        line = LineString(hedge["p"])
        near = [ways[k] for k in tree.query(line, predicate="intersects")]
        inside = line.intersection(shapely.union_all(near))
        cuts = [
            [
                round(line.project(part.interpolate(0.5, normalized=True)), 2),
                round(part.length, 2),
                0,
            ]
            for part in shapely.get_parts(inside)
            if part.length >= ON_LINE
        ]
        old = hedge.get("gates", [])
        gates = sorted([*old, *(cut for cut in cuts if cut not in old)])
        result.append(dict(hedge) | ({"gates": gates} if gates else {}))
    return result
