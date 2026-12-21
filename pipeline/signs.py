# SPDX-License-Identifier: GPL-3.0-or-later
"""Place street-name posts using OSM topology and LoD2 footprints."""

import json
import math
import unicodedata
from collections import defaultdict
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from shapely import STRtree, get_parts, prepare, unary_union
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.base import BaseGeometry

from . import RADIUS, E, N, area_shape, inside_area, legacy_area
from .osm import OsmElement, way_line
from .roadwidth import (
    CLASS_WIDTHS,
    carriageway_width,
    half_width,
    is_carriageway_area,
    polygon_edge,
    polygons_near,
)

ACCESS_ROADS = {"driveway", "parking_aisle", "drive-through", "emergency_access"}
SETBACK = 0.6
POST_RADIUS = 0.04
# Plates are up to 1 m wide and centred on the post: half a plate plus 0.1 m margin.
PLATE_CLEARANCE = 0.6
MIN_SPACING = 8
MAX_CORNER_DISTANCE = 20
CORNER_STEP = 0.25
STREET_REACH = 25
ANGLE_EPSILON = 1e-8
# A name change whose road bends less than this counts as straight.
STRAIGHT_TOLERANCE = math.radians(10)
XY = tuple[float, float]
# A street-name plate: {"name": ..., "heading": ...}.
Plate = dict[str, str | float]
# A usable corner of a junction and the plates of its post.
Corner = tuple[XY, list[Plate]]
# A junction: node, centre and its corners in corner order.
Site = tuple[int, XY, list[Corner]]
# An accepted post: node, centre, position, plates and all corners of the junction.
Accepted = tuple[int, XY, XY, list[Plate], list[Corner]]


@dataclass
class Road:
    identifier: int
    nodes: list[int]
    line: LineString
    name: str
    width: float
    # The mapped carriageway polygons that fit this road.
    areas: list[Polygon]
    joins: bool

    def half_width_at(self, point: XY) -> float:
        """Return the half width at a junction: a polygon edge near it, else width / 2."""
        return half_width(self.line, self.width, polygons_near(self.areas, Point(point)))

    def band(self, margin: float) -> BaseGeometry:
        """Return the carriageway band of rules 2 to 4 plus `margin`.

        Where a fitting polygon is mapped, the polygon is the carriageway, so the
        band leaves that stretch out.
        """
        reach = self.width / 2 + margin
        mapped = self.line.intersection(unary_union(self.areas))
        return self.line.buffer(reach).difference(mapped.buffer(reach, cap_style="flat"))


@dataclass
class Arm:
    road: Road
    angle: float


def carriageway_areas(elements: Iterable[OsmElement]) -> list[Polygon]:
    """Return the mapped carriageway polygons (`area:highway`) in the local frame."""
    areas = []
    for item in elements:
        if item["type"] == "way" and is_carriageway_area(item.get("tags", {})):
            outline = way_line(item["geometry"])
            if outline.is_ring:
                areas.append(Polygon(outline))
    return areas


def read_network(osm_path: Path) -> tuple[list[Road], list[Polygon]]:
    """Return the roads that count, sorted by way ID, and the carriageway polygons."""
    elements: list[OsmElement] = json.loads(osm_path.read_text(encoding="utf-8"))["elements"]
    areas = carriageway_areas(elements)
    roads = sorted(read_roads(elements, areas), key=lambda road: road.identifier)
    return roads, areas


def read_roads(elements: Iterable[OsmElement], areas: Sequence[Polygon]) -> Iterator[Road]:
    for item in elements:
        tags = item.get("tags", {})
        kind = tags.get("highway", "").removesuffix("_link")
        coords = item.get("geometry", [])
        nodes = item.get("nodes", [])
        if item["type"] != "way" or kind not in CLASS_WIDTHS or len(coords) != len(nodes):
            continue
        if len(coords) < 2:
            continue
        name = unicodedata.normalize("NFC", tags.get("name", "")).strip()
        joins = kind != "service" or tags.get("service") not in ACCESS_ROADS or bool(name)
        line = way_line(coords)
        width = carriageway_width(tags)
        fitting = [polygon for polygon in areas if polygon_edge(line, width, polygon) is not None]
        yield Road(item["id"], nodes, line, name, width, fitting, joins)


def junctions(roads: Iterable[Road], radius: float | None) -> Iterator[tuple[int, XY, list[Arm]]]:
    incidents: defaultdict[int, list[tuple[XY, Arm]]] = defaultdict(list)
    for road in roads:
        if not road.joins:
            continue
        points = list(road.line.coords)
        for i, (x, z) in enumerate(points):
            if not inside_area(x, z, radius):
                continue
            for j in (i - 1, i + 1):
                if not 0 <= j < len(points):
                    continue
                dx, dz = points[j][0] - x, points[j][1] - z
                if dx or dz:
                    incidents[road.nodes[i]].append(
                        ((x, z), Arm(road, math.atan2(dz, dx) % math.tau))
                    )

    for node, entries in incidents.items():
        ways = {arm.road.identifier: arm.road for _, arm in entries}
        names = {road.name for road in ways.values()}
        named = names - {""}
        if len(ways) >= 2 and named and (len(named) >= 2 or "" in names):
            yield node, entries[0][0], [arm for _, arm in entries]


def offsets(centre: XY, arms: Iterable[Arm]) -> Iterator[tuple[float, float, tuple[float, float]]]:
    """Yield (dx, dz, bounding) per usable corner; bounding holds the angles of its two arms."""
    widths: dict[float, float] = {}
    for arm in arms:
        reach = arm.road.half_width_at(centre) + SETBACK
        widths[arm.angle] = max(widths.get(arm.angle, 0), reach)
    angles = sorted(widths)
    for i, angle in enumerate(angles):
        other = angles[(i + 1) % len(angles)]
        gap = (other - angle) % math.tau
        if gap <= ANGLE_EPSILON:
            continue
        if abs(gap - math.pi) <= STRAIGHT_TOLERANCE:
            if len(angles) == 2:
                # Stand on the bisector, clear of the wider road on both sides.
                bisector = angle + gap / 2
                distance = max(widths.values()) / math.sin(gap / 2)
                yield math.cos(bisector) * distance, math.sin(bisector) * distance, (angle, other)
            continue
        if gap > math.pi:
            continue

        # Intersect the inward offsets of both arms bounding this corner.
        normal = widths[angle]
        along = (widths[other] + normal * math.cos(gap)) / math.sin(gap)
        corner = (
            along * math.cos(angle) - normal * math.sin(angle),
            along * math.sin(angle) + normal * math.cos(angle),
        )
        # The bisector point clears the wider arm on both sides; use it when nearer.
        bisector = angle + gap / 2
        distance = max(widths[angle], widths[other]) / math.sin(gap / 2)
        if distance < math.hypot(*corner):
            yield math.cos(bisector) * distance, math.sin(bisector) * distance, (angle, other)
        else:
            yield *corner, (angle, other)


def clear_road_corner(centre: XY, dx: float, dz: float, roadway: BaseGeometry | None) -> XY | None:
    """Move along the same corner ray until the post clears the drawn carriageway."""
    distance = math.hypot(dx, dz)
    if roadway is None:
        return dx, dz
    for step in range(int((MAX_CORNER_DISTANCE - distance) / CORNER_STEP) + 1):
        scale = 1 + step * CORNER_STEP / distance
        x, z = dx * scale, dz * scale
        if not roadway.intersects(Point(centre[0] + x, centre[1] + z)):
            return x, z
    return None


def free_corners(
    centre: XY,
    arms: Iterable[Arm],
    road_index: STRtree,
    building_index: STRtree,
    radius: float | None,
    roadway: BaseGeometry | None = None,
) -> Iterator[tuple[XY, float, tuple[float, float]]]:
    """Yield each usable corner as (position, direction, bounding), in corner order."""
    x, z = centre
    for ox, oz, bounding in offsets(centre, arms):
        if (
            math.hypot(ox, oz) > MAX_CORNER_DISTANCE
            or (corner := clear_road_corner(centre, ox, oz, roadway)) is None
        ):
            continue
        dx, dz = corner
        px, pz = round(x + dx, 3), round(z + dz, 3)
        if not inside_area(px, pz, radius):
            continue
        if road_index.query(Point(px, pz), predicate="intersects").size:
            continue
        if building_index.query(
            Point(E + px, N - pz), predicate="dwithin", distance=PLATE_CLEARANCE
        ).size:
            continue
        yield (px, pz), math.atan2(dz, dx), bounding


def plates(arms: Iterable[Arm], direction: float, bounding: tuple[float, float]) -> list[Plate]:
    # The streets of the two arms bounding the corner come first, then the arms that
    # face the post most. Each `name` value is one street and gets at most one plate.
    def facing(arm: Arm) -> tuple[bool, float, int]:
        return (
            arm.angle not in bounding,
            -round(math.cos(arm.angle - direction), 9),
            arm.road.identifier,
        )

    headings: dict[str, float] = {}
    for arm in sorted(arms, key=facing):
        if arm.road.name:
            headings.setdefault(arm.road.name, round(arm.angle % math.pi, 6))
    return [{"name": name, "heading": heading} for name, heading in list(headings.items())[:2]]


def build_signs(
    osm_path: Path,
    footprints: Iterable[BaseGeometry],
    *,
    radius: float | None = None,
    roadway: BaseGeometry | None = None,
) -> list[dict[str, float | list[Plate]]]:
    """Return sign records in local x, z. Footprints use EPSG:25832.

    The client places each post on its own terrain, so records carry no height.
    """
    roads, areas = read_network(osm_path)
    road_index = STRtree(
        [road.band(POST_RADIUS) for road in roads]
        + [polygon.buffer(POST_RADIUS) for polygon in areas]
    )
    building_index = STRtree(list(footprints))
    if roadway is not None:
        roadway = roadway.buffer(SETBACK)
        prepare(roadway)
    sites: list[Site] = []
    for node, centre, arms in junctions(roads, radius):
        corners = [
            (position, plates(arms, direction, bounding))
            for position, direction, bounding in free_corners(
                centre, arms, road_index, building_index, radius, roadway
            )
        ]
        if corners:
            sites.append((node, centre, corners))
    return [{"x": x, "z": z, "plates": labels} for _, _, (x, z), labels in space_out(sites)]


def clear(position: XY, posts: Iterable[XY]) -> bool:
    return all(math.dist(position, post) >= MIN_SPACING for post in posts)


def make_room(accepted: Sequence[Accepted], position: XY) -> list[Accepted] | None:
    """Move the accepted posts closer than MIN_SPACING to `position` to other free corners.

    Return the moved list, or None when one of them has no corner left.
    """
    moved = list(accepted)
    for index, (node, centre, post, _, corners) in enumerate(accepted):
        if clear(post, [position]):
            continue
        others = [entry[2] for entry in moved[:index] + moved[index + 1 :]] + [position]
        spot = next(((spot, labels) for spot, labels in corners if clear(spot, others)), None)
        if spot is None:
            return None
        moved[index] = (node, centre, *spot, corners)
    return moved


def space_out(sites: Iterable[Site]) -> list[tuple[int, XY, XY, list[Plate]]]:
    """Keep junctions and posts at least MIN_SPACING apart, in node order.

    Junctions whose first post has more plates go first. A junction near an
    accepted one shares its post; otherwise it takes its first corner that keeps
    clear of every accepted post. When no corner is clear, it takes its first corner
    for which the nearby accepted posts can move to other free corners.
    """
    accepted: list[Accepted] = []
    for node, centre, corners in sorted(sites, key=lambda site: (-len(site[2][0][1]), site[0])):
        if any(math.dist(centre, other) < MIN_SPACING for _, other, _, _, _ in accepted):
            continue
        posts = [entry[2] for entry in accepted]
        free = [(spot, labels) for spot, labels in corners if clear(spot, posts)]
        if free:
            accepted.append((node, centre, *free[0], corners))
            continue
        for spot, labels in corners:
            if (moved := make_room(accepted, spot)) is not None:
                accepted = [*moved, (node, centre, spot, labels, corners)]
                break
    return [entry[:4] for entry in sorted(accepted, key=lambda entry: entry[0])]


def street_lines(
    osm_path: Path, *, radius: float | None = None
) -> list[dict[str, str | list[list[float]]]]:
    """Return named road polylines that reach into the slice, in the local frame."""
    roads = read_network(osm_path)[0]
    if radius is not None or legacy_area():
        centre = Point(0, 0)
        reach = (RADIUS if radius is None else radius) + STREET_REACH
        lines = ((road.name, road.line) for road in roads if road.line.distance(centre) <= reach)
    else:
        area = area_shape(margin=STREET_REACH)
        lines = (
            (road.name, part)
            for road in roads
            for part in get_parts(road.line.intersection(area))
            if part.geom_type == "LineString" and not part.is_empty
        )
    return [
        {
            "name": name,
            # Centimetres keep the 25 m HUD reach exact to within 1 cm.
            "points": [[round(x, 2), round(z, 2)] for x, z in line.coords],
        }
        for name, line in lines
        if name
    ]


def encode(signs: Sequence[Mapping[str, object]], streets: Sequence[Mapping[str, object]]) -> bytes:
    """Return the compact UTF-8 JSON of signs.json."""
    document = {"signs": signs, "streets": streets}
    return json.dumps(document, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode(
        "utf-8"
    )
