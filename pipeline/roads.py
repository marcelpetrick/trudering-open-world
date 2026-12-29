# SPDX-License-Identifier: GPL-3.0-or-later
"""Road surfaces from ALKIS and OSM (REQ-017, REQ-032).

All geometry is in the local frame: x = E - origin.e, z = -(N - origin.n), so north is -z.
The ALKIS street area sets the surface outline where available. On uncovered stretches,
buffer the OSM ways with flat caps and fill the junction corners between neighbouring arms.
Join the surfaces on a 0.01 m grid and triangulate them. The client drapes the mesh on the
terrain triangles.
"""

import json
import math
import struct
from collections import defaultdict
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from functools import cached_property
from pathlib import Path
from typing import TypedDict, cast
from unicodedata import normalize

import numpy as np
import shapely
from numpy.typing import ArrayLike, NDArray
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import substring

from . import EXTENT, STEP, area_shape
from .alkis import read_parcels
from .deltas import pack_deltas, unpack_deltas
from .osm import OsmElement, way_line
from .rasters import Terrain
from .roadgraph import directions, drivable, lane_offset
from .roadwidth import (
    CLASS_WIDTHS,
    FOOTWAY_WIDTH,
    carriageway_width,
    half_width,
    is_carriageway_area,
    metric_width,
    polygon_edge,
    polygons_near,
)
from .street_ground import bridge_area, bridge_ways

CAR_ROADS = CLASS_WIDTHS.keys() - {"pedestrian"}
PEDESTRIAN_AREAS = frozenset({"pedestrian", "footway", "platform", "bus_stop"})
# Sidewalk width per mapped side (research.md §15.3).
SIDEWALK_WIDTHS = {
    "primary": 2.5,
    "secondary": 2.5,
    "tertiary": 2.0,
    "unclassified": 1.8,
    "residential": 1.8,
    "living_street": 1.8,
    "service": 1.5,
}
GRID = 0.01
MITRE_LIMIT = 2.0
KERB_HEIGHT = 0.12
KERB_HEIGHTS: dict[str | None, float] = {"raised": 0.12, "lowered": 0.03, "flush": 0.0, "no": 0.0}
# A lowered kerb rises back to the full height over this distance.
KERB_RAMP = 1.0
# Kerb height where a driveway crosses the sidewalk (Bordsteinabsenkung).
DRIVEWAY_KERB = 0.03
# Extend the sidewalk through a gap up to 1 m. Wider gaps between the road and a
# mapped sidewalk become grass. Use 6 m of edge-to-edge reach to infer the pair
# because the data do not link each separately mapped sidewalk to its road.
SNAP_GAP = 1.0
VERGE_REACH = 6.0
# Width of the concrete kerb stone on top of the sidewalk edge.
KERB_WIDTH = 0.15
# The road surface lies this far above the terrain triangles.
ROAD_LIFT = 0.03
# Paint lies 2.5 cm above the asphalt: more than the drape tolerance above (src/roads/drape.ts),
# so the drawn paint stays on top where the asphalt is draped coarsely.
PAINT_LIFT = 0.025
# Sidewalk edges that do not meet a road reach this far below the ground.
SKIRT_DEPTH = 0.2
# Tags that a crossing node on the road lends to the crossing way through it.
CROSSING_KEYS = ("crossing", "crossing:markings", "crossing_ref", "kerb", "kerb:height")
# A crossing mapped only as a node reaches this far beyond the default carriageway edge.
CROSSING_REACH = 1.0
# Zebra bars: width and gap along the crossing, and length across it.
STRIPE = 0.5
CROSSING_LENGTH = 3.0
LINE_WIDTH = 0.12
TILE = 200
PARCEL_EDGE_STEP = 2.0
PARCEL_SIDEWALK_REACH = 2.5
PARCEL_WIDTH_MARGIN = 0.20
PARKING_STRIP_WIDTH = 2.0
PARCEL_CURVE_TOLERANCE = 0.04
LANE_CLEARANCE = 0.20
MEDIAN_REACH = 12.0
MEDIAN_CORNER = 0.25
PARCEL_RADIUS = {"motorway": 8, "trunk": 8, "primary": 8, "secondary": 8, "tertiary": 6}
MATERIALS = ("asphalt", "paving", "concrete", "paint", "grass")
MAGIC = b"RDS1"
# Format 3 stores every buffer as differences (deltas.py).
FORMAT = 3
LIFT_UNIT = 0.001
POSITION_SCALE = 100

Vec = NDArray[np.float64]
GeoArray = NDArray[np.object_]
# A coordinate pair of a shapely line or of a computed point.
XY = tuple[float, ...]
Tile = tuple[int, int]
# (width, asphalt) of an attached sidewalk.
Sidewalk = tuple[float, bool]
# Half width, left and right sidewalks, major or driveway, and the fitting polygons.
Profile = tuple[float, Sidewalk | None, Sidewalk | None, bool, list[Polygon]]
# Lifts in metres, or the Mesh.across columns, at world x and z.
Lift = Callable[[Vec, Vec], NDArray[np.floating]]
Across = Callable[[Vec, Vec], NDArray[np.int16]]
# (positions, lifts, indices[, across]) of one triangulated piece.
Part = tuple[NDArray[np.integer], ...]


class MeshEntry(TypedDict):
    x: int
    z: int
    material: str
    vertices: int
    triangles: int
    indexBytes: int
    across: bool
    offset: int


class EdgeEntry(TypedDict):
    x: int
    z: int
    runs: int
    points: int
    offset: int


class Header(TypedDict):
    """The JSON header of roads.bin."""

    format: int
    tileSize: int
    positionUnit: float
    liftUnit: float
    edgeBottoms: list[float]
    edgeMaterial: str
    materials: list[str]
    meshes: list[MeshEntry]
    edges: list[EdgeEntry]
    stats: dict[str, object]


@dataclass(frozen=True)
class Way:
    id: int
    tags: dict[str, str]
    nodes: tuple[int, ...]
    line: LineString

    @property
    def kind(self) -> str:
        return self.tags.get("highway", "").removesuffix("_link")

    @property
    def is_area(self) -> bool:
        return self.tags.get("area") == "yes"


@dataclass(frozen=True)
class Arm:
    """One way leaving a junction node: unit direction and the half widths on each side.

    ccw and cw are the sides counter-clockwise and clockwise of the direction in the x-z
    plane. Because north is -z, the counter-clockwise side is the right side on the map.
    """

    direction: tuple[float, float]
    ccw: float
    cw: float
    major: bool


@dataclass(frozen=True)
class Ground:
    """Terrain heights from the same triangles as the drawn terrain mesh.

    Each 2 m cell is split along the diagonal from its south-west to its north-east
    corner, as in three.js PlaneGeometry (triangles NW-SW-NE and SW-SE-NE).
    """

    grid: np.ndarray
    x_min: float
    z_min: float
    step: float

    @classmethod
    def of(cls, terrain: Terrain) -> Ground:
        return cls(terrain.grid, terrain.x_min, terrain.z_min, STEP)

    def heights(self, x: ArrayLike, z: ArrayLike) -> Vec:
        rows, cols = self.grid.shape
        col = np.clip((np.asarray(x, dtype=float) - self.x_min) / self.step, 0, cols - 1)
        row = np.clip((np.asarray(z, dtype=float) - self.z_min) / self.step, 0, rows - 1)
        i = np.minimum(np.floor(col).astype(int), cols - 2)
        j = np.minimum(np.floor(row).astype(int), rows - 2)
        u, v = col - i, row - j
        nw, ne = self.grid[j, i] / 100, self.grid[j, i + 1] / 100
        sw, se = self.grid[j + 1, i] / 100, self.grid[j + 1, i + 1] / 100
        north_west = nw + u * (ne - nw) + v * (sw - nw)
        south_east = se + (1 - u) * (sw - se) + (1 - v) * (ne - se)
        return cast(Vec, np.where(u + v <= 1, north_west, south_east))


@dataclass(frozen=True)
class Kerbs:
    """Height of the raised surfaces: 0.12 m, or a tagged height at a kerb zone.

    zones: (polygon, height) pairs. Within KERB_RAMP of a zone the height changes linearly
    from the zone height to KERB_HEIGHT; the nearest zone counts.
    """

    zones: tuple[tuple[BaseGeometry, float], ...] = ()

    @cached_property
    def tree(self) -> shapely.STRtree:
        return shapely.STRtree([polygon for polygon, _ in self.zones])

    @cached_property
    def regions(self) -> tuple[BaseGeometry, BaseGeometry, BaseGeometry]:
        """The union of the zones, of the ramps around them, and of both."""
        zones = shapely.union_all([polygon for polygon, _ in self.zones])
        ramps = shapely.union_all([polygon.buffer(KERB_RAMP) for polygon, _ in self.zones])
        return zones, shapely.difference(ramps, zones), ramps

    def lift(self, x: ArrayLike, z: ArrayLike) -> Vec:
        x, z = np.asarray(x, dtype=float), np.asarray(z, dtype=float)
        height = np.full(x.shape, KERB_HEIGHT)
        if self.zones:
            found, distance = self.tree.query_nearest(
                shapely.points(x, z), max_distance=KERB_RAMP, return_distance=True
            )
            # Keep one zone per point: the first of equally near ones.
            points, first = np.unique(found[0], return_index=True)
            zone_height = np.array([value for _, value in self.zones])[found[1][first]]
            share = np.minimum(distance[first] / KERB_RAMP, 1)
            height[points] = zone_height + (KERB_HEIGHT - zone_height) * share
        return cast(Vec, ROAD_LIFT + height)


@dataclass
class Layers:
    carriageway: BaseGeometry
    driveway: BaseGeometry
    paving: BaseGeometry
    walk_asphalt: BaseGeometry
    kerb: BaseGeometry
    paint: BaseGeometry
    kerbs: Kerbs
    crossings: int = 0
    marked: int = 0
    centrelines: dict[str, float] = field(default_factory=dict)
    verge: BaseGeometry = field(default_factory=Polygon)
    driveways: int = 0
    # (centreline, half width) of every car way, for the offset across the road.
    axes: list[tuple[BaseGeometry, float]] = field(default_factory=list)
    flat_verge: BaseGeometry = field(default_factory=Polygon)
    parking: BaseGeometry = field(default_factory=Polygon)
    parking_exclusions: BaseGeometry = field(default_factory=Polygon)
    # The bare top and the walls of the bridges, from street_ground.level.
    concrete: BaseGeometry = field(default_factory=Polygon)

    @cached_property
    def raised(self) -> BaseGeometry:
        return merge([self.paving, self.walk_asphalt, self.kerb, self.verge])

    @property
    def road(self) -> BaseGeometry:
        return merge([self.carriageway, self.driveway])


@dataclass
class Mesh:
    """Triangles of one material in one tile, before they are draped on the terrain.

    positions: x and z in centimetres from the tile corner. lifts: millimetres above the
    terrain triangles. The loader cuts each triangle along the terrain triangles and puts
    each vertex at the terrain height plus the interpolated lift.
    """

    tile: Tile
    material: str
    positions: np.ndarray
    lifts: np.ndarray
    indices: np.ndarray
    # Asphalt only: per vertex the offset from the nearest car way centreline (positive on
    # its right) and that way's half width, both in centimetres; 0 and 0 on walking asphalt.
    across: np.ndarray | None = None

    def xz(self) -> Vec:
        return cast(Vec, np.asarray(self.tile) + self.positions / POSITION_SCALE)

    def area(self) -> float:
        a, b, c = (self.xz()[self.indices[:, k]] for k in range(3))
        return float(np.abs(signed_area(a, b, c)).sum() / 2)


@dataclass
class Edges:
    """Polylines along the edges of the raised surfaces in one tile.

    Each run is (positions, top lifts, kerb). A kerb run reaches down to the road surface,
    any other run to SKIRT_DEPTH below the ground. The raised surface is on the right of
    the run direction, so the faces point away from it.
    """

    tile: Tile
    runs: list[tuple[np.ndarray, np.ndarray, bool]]


def signed_area(a: np.ndarray, b: np.ndarray, c: np.ndarray) -> np.ndarray:
    """Twice the signed area in the x-z plane; negative triangles face up (+y)."""
    return cast(
        np.ndarray,
        (b[..., 0] - a[..., 0]) * (c[..., 1] - a[..., 1])
        - (b[..., 1] - a[..., 1]) * (c[..., 0] - a[..., 0]),
    )


def read_ways(elements: Sequence[OsmElement], area: BaseGeometry) -> list[Way]:
    """Highway ways at ground level that reach into the area, in the local frame.

    The ground is lifted below the bridges of streets (street_ground.py), so their ways count too.
    """
    ways = []
    lifted = bridge_ways(elements)
    for item in elements:
        tags = item.get("tags", {})
        if item["type"] != "way" or "highway" not in tags:
            continue
        # Tunnels and bridges for walkers need their own levels; they are not draped on the terrain.
        if tags.get("tunnel") in ("yes", "culvert") or (
            tags.get("bridge", "no") != "no" and item["id"] not in lifted
        ):
            continue
        line = way_line(item["geometry"])
        if line.intersects(area):
            ways.append(Way(item["id"], tags, tuple(item["nodes"]), line))
    return ways


def mapped_polygons(
    elements: Iterable[OsmElement], area: BaseGeometry, keep: Callable[[Mapping[str, str]], bool]
) -> list[Polygon]:
    """Closed ways whose tags pass keep and that reach into the area, as polygons."""
    found = []
    for item in elements:
        if item["type"] == "way" and keep(item.get("tags", {})):
            outline = way_line(item["geometry"])
            if outline.is_ring and outline.intersects(area):
                found.append(Polygon(outline))
    return found


def carriageway_areas(elements: Iterable[OsmElement], area: BaseGeometry) -> list[Polygon]:
    """Mapped carriageway polygons (`area:highway`) that reach into the area (width rule 1)."""
    return mapped_polygons(elements, area, is_carriageway_area)


def walking_areas(elements: Iterable[OsmElement], area: BaseGeometry) -> list[Polygon]:
    """Mapped pedestrian areas (`area:highway=pedestrian` or `footway`): walking surface."""
    return mapped_polygons(
        elements, area, lambda tags: tags.get("area:highway") in PEDESTRIAN_AREAS
    )


def unit(start: XY, end: XY) -> tuple[float, float]:
    dx, dz = end[0] - start[0], end[1] - start[1]
    length = math.hypot(dx, dz)
    return (dx / length, dz / length)


def corner(centre: XY, a: Arm, b: Arm) -> Polygon | None:
    """Fill between arm a and the next arm b counter-clockwise, or None if there is no gap.

    The bevel triangle joins the two edge points at the node. Where the gap is on the outer
    side, the two edge lines meet behind the node; that mitre point is added while it stays
    within MITRE_LIMIT half widths of the node.
    """
    (ax, az), (bx, bz) = a.direction, b.direction
    pa = (centre[0] - az * a.ccw, centre[1] + ax * a.ccw)
    pb = (centre[0] + bz * b.cw, centre[1] - bx * b.cw)
    points = [centre, pa, pb]
    cross = ax * bz - az * bx
    if abs(cross) > 1e-9:
        t = ((pb[0] - pa[0]) * bz - (pb[1] - pa[1]) * bx) / cross
        s = ((pb[0] - pa[0]) * az - (pb[1] - pa[1]) * ax) / cross
        mitre = (pa[0] + t * ax, pa[1] + t * az)
        reach = math.dist(mitre, centre) / max(a.ccw, b.cw)
        if t < 0 and s < 0 and reach <= MITRE_LIMIT:
            points.insert(2, mitre)
    fill = Polygon(points)
    return fill if fill.area > 1e-9 else None


def junctions(
    ways: Iterable[Way],
    widths: Callable[[Way, XY], tuple[tuple[float, float], tuple[float, float], bool]],
) -> list[tuple[bool, Polygon | None, Polygon | None]]:
    """Corner fills at nodes shared by two or more ways: (major, base fill, outer fill)."""
    users: defaultdict[int, set[int]] = defaultdict(set)
    for way in ways:
        for node in way.nodes:
            users[node].add(way.id)
    arms: defaultdict[int, list[tuple[XY, Arm, Arm]]] = defaultdict(list)
    for way in ways:
        coords = list(way.line.coords)
        for i, node in enumerate(way.nodes):
            if len(users[node]) < 2:
                continue
            (ccw, cw), (ccw_out, cw_out), major = widths(way, coords[i])
            for j, forward in ((i + 1, True), (i - 1, False)):
                if 0 <= j < len(coords) and coords[j] != coords[i]:
                    d = unit(coords[i], coords[j])
                    base = (ccw, cw) if forward else (cw, ccw)
                    outer = (ccw_out, cw_out) if forward else (cw_out, ccw_out)
                    arms[node].append((coords[i], Arm(d, *base, major), Arm(d, *outer, major)))
    fills: list[tuple[bool, Polygon | None, Polygon | None]] = []
    for items in arms.values():
        items.sort(key=lambda item: math.atan2(item[1].direction[1], item[1].direction[0]))
        centre = items[0][0]
        for k, (_, a, a_out) in enumerate(items):
            _, b, b_out = items[(k + 1) % len(items)]
            major = a.major and b.major
            outer_fill = None
            if a_out.ccw > a.ccw or b_out.cw > b.cw:
                outer_fill = corner(centre, a_out, b_out)
            fills.append((major, corner(centre, a, b), outer_fill))
    return fills


def sidewalk_tag(tags: Mapping[str, str], side: str) -> str | None:
    """Resolve the side-specific, two-sided and general sidewalk tags in order."""
    value = tags.get(f"sidewalk:{side}") or tags.get("sidewalk:both")
    if value is not None:
        return value
    value = tags.get("sidewalk")
    if value in ("yes", "both", side):
        return "yes"
    if value == "separate":
        return value
    return "no" if value in ("left", "right", "no", "none") else None


def sidewalk(tags: Mapping[str, str], side: str, kind: str) -> Sidewalk | None:
    """(width, asphalt) of an attached sidewalk on the left or right side, or None."""
    if sidewalk_tag(tags, side) != "yes":
        return None
    width = (
        metric_width(tags.get(f"sidewalk:{side}:width"))
        or metric_width(tags.get("sidewalk:both:width"))
        or SIDEWALK_WIDTHS.get(kind, FOOTWAY_WIDTH)
    )
    surface = (
        tags.get(f"sidewalk:{side}:surface")
        or tags.get("sidewalk:both:surface")
        or tags.get("sidewalk:surface")
    )
    return width, surface == "asphalt"


def markings(tags: Mapping[str, str]) -> str | None:
    """'bars', 'lines', 'dashes' or None, from the crossing tags."""
    value = tags.get("crossing:markings")
    if value is None:
        marked = tags.get("crossing_ref") == "zebra" or tags.get("crossing") in ("zebra", "marked")
        value = "zebra" if marked else "no"
    if value in ("yes", "zebra") or value.startswith("ladder"):
        return "bars"
    return {"lines": "lines", "dashes": "dashes", "dots": "dashes"}.get(value)


def bars(piece: LineString, across: float) -> list[Polygon]:
    """Bars STRIPE wide and STRIPE apart along the piece, centred, each across metres long."""
    count = math.floor((piece.length + STRIPE) / (2 * STRIPE))
    start = (piece.length - (2 * count - 1) * STRIPE) / 2
    return [
        cast(
            "Polygon",
            substring(piece, start + 2 * k * STRIPE, start + (2 * k + 1) * STRIPE).buffer(
                across / 2, cap_style="flat"
            ),
        )
        for k in range(count)
    ]


def stripes(line: BaseGeometry, style: str, carriageway: BaseGeometry) -> list[BaseGeometry]:
    shapes: list[BaseGeometry] = []
    parts = shapely.get_parts(line.intersection(carriageway))
    for piece in parts[shapely.get_type_id(parts) == 1]:
        if style == "bars":
            shapes += bars(piece, CROSSING_LENGTH)
        else:
            outer = piece.buffer(CROSSING_LENGTH / 2, cap_style="flat")
            inner = piece.buffer(CROSSING_LENGTH / 2 - LINE_WIDTH, cap_style="flat")
            edges = outer.difference(inner)
            if style == "dashes":
                edges = edges.intersection(shapely.union_all(bars(piece, 2 * CROSSING_LENGTH)))
            shapes.append(edges)
    return shapes


def tagged_height(value: str | None) -> float | None:
    """A height tag in metres: a number from 0 up, else None."""
    try:
        # float(None) raises the TypeError handled below.
        height = float(value)  # type: ignore[arg-type]
    except TypeError, ValueError:
        return None
    return height if 0 <= height < math.inf else None


def kerb_height(tags: Mapping[str, str]) -> float | None:
    """The tagged kerb height where it differs from KERB_HEIGHT, else None."""
    height = tagged_height(tags.get("kerb:height"))
    if height is None:
        height = KERB_HEIGHTS.get(tags.get("kerb"))
    return None if height is None or height == KERB_HEIGHT else height


def kerb_zone(way: Way, half: float) -> tuple[BaseGeometry, float] | None:
    """(polygon, kerb height) for a pedestrian way with a tagged kerb, or None."""
    height = kerb_height(way.tags)
    return None if height is None else (way.line.buffer(half, cap_style="flat"), height)


def is_crossing_node(tags: Mapping[str, str]) -> bool:
    return tags.get("highway") == "crossing"


def is_kerb_node(tags: Mapping[str, str]) -> bool:
    return not is_crossing_node(tags) and (
        tags.get("barrier") == "kerb" or "kerb" in tags or "kerb:height" in tags
    )


def node_tags(elements: Iterable[OsmElement]) -> dict[int, dict[str, str]]:
    """Tags of the separately mapped crossing and kerb nodes, by node id."""
    return {
        item["id"]: item["tags"]
        for item in elements
        if item["type"] == "node"
        and (is_crossing_node(item.get("tags", {})) or is_kerb_node(item.get("tags", {})))
    }


def lend_crossing_tags(way: Way, nodes: Mapping[int, dict[str, str]]) -> Way:
    """The way with the crossing tags of its crossing nodes; tags on the way itself win."""
    lent: dict[str, str] = {}
    for node in way.nodes:
        tags = nodes.get(node, {})
        if is_crossing_node(tags):
            lent |= {key: tags[key] for key in CROSSING_KEYS if key in tags}
    return Way(way.id, lent | way.tags, way.nodes, way.line) if lent else way


def lone_crossings(
    car: Iterable[Way],
    walks: Iterable[Way],
    nodes: Mapping[int, dict[str, str]],
    half_of: Callable[[Way], float],
) -> Iterator[Way]:
    """Crossings mapped only as a node on a car way, as footway=crossing lines across it.

    A crossing node that a mapped crossing way passes through belongs to that way.
    """
    crossed = {node for way in walks if way.tags.get("footway") == "crossing" for node in way.nodes}
    for way in car:
        coords = way.line.coords
        for i, node in enumerate(way.nodes):
            tags = nodes.get(node, {})
            if not is_crossing_node(tags) or node in crossed:
                continue
            crossed.add(node)
            dx, dz = unit(coords[max(i - 1, 0)], coords[min(i + 1, len(coords) - 1)])
            reach = half_of(way) + CROSSING_REACH
            x, z = coords[i]
            line = LineString([(x + dz * reach, z - dx * reach), (x - dz * reach, z + dx * reach)])
            tags = tags | {"highway": "footway", "footway": "crossing"}
            yield Way(-node, tags, (node,), line)


def kerb_node_zones(
    ways: Iterable[Way], nodes: Mapping[int, dict[str, str]]
) -> list[tuple[BaseGeometry, float]]:
    """(polygon, height) around each kerb node with a tagged height, one footway wide."""
    zones: dict[int, tuple[BaseGeometry, float]] = {}
    for way in ways:
        for node, point in zip(way.nodes, way.line.coords, strict=True):
            height = kerb_height(nodes.get(node, {})) if is_kerb_node(nodes.get(node, {})) else None
            if height is not None and node not in zones:
                zones[node] = Point(point).buffer(FOOTWAY_WIDTH / 2), height
    return list(zones.values())


def buffer(line: BaseGeometry, distance: float, **options: bool) -> Polygon:
    return cast(
        "Polygon",
        line.buffer(
            distance, cap_style="flat", join_style="mitre", mitre_limit=MITRE_LIMIT, **options
        ),
    )


def car_profile(way: Way, mapped: Iterable[Polygon]) -> Profile:
    """Half width, left and right sidewalks, major or driveway, and the fitting polygons."""
    width = carriageway_width(way.tags)
    major = way.tags.get("service") != "driveway"
    left = sidewalk(way.tags, "left", way.kind) if major else None
    right = sidewalk(way.tags, "right", way.kind) if major else None
    fitting = [polygon for polygon in mapped if polygon_edge(way.line, width, polygon) is not None]
    return width / 2, left, right, major, fitting


def mapped_stretches(
    way: Way, half: float, fitting: Iterable[Polygon], margin: float = 0
) -> Iterator[tuple[BaseGeometry, float]]:
    """(corridor, edge) per fitting polygon.

    The corridor covers the stretch of the way inside the polygon, margin metres beyond the
    wider of the polygon edge and the half width. The edge is polygon_edge.
    """
    for polygon in fitting:
        # car_profile keeps only the polygons that fit, so each one has an edge.
        edge = cast(float, polygon_edge(way.line, 2 * half, polygon))
        yield buffer(way.line.intersection(polygon), max(half, edge) + margin), edge


def car_band(way: Way, half: float, fitting: list[Polygon]) -> list[BaseGeometry]:
    """The carriageway of a way: the fitting polygons on their stretch, the buffer elsewhere."""
    band: BaseGeometry = buffer(way.line, half)
    for corridor, _ in mapped_stretches(way, half, fitting):
        band = band.difference(corridor)
    return [band, *fitting]


def side_edge(line: BaseGeometry, polygon: BaseGeometry, sign: int, reach: float) -> float:
    """Distance from the centreline to the farthest outline vertex on one side of it.

    Only the part of the polygon within reach on that side counts, so each side of a
    lopsided polygon keeps its own edge.
    """
    inside = line.intersection(polygon)
    side = polygon.intersection(buffer(inside, sign * reach, single_sided=True))
    corners = shapely.points(shapely.get_coordinates(side))
    return float(shapely.distance(inside, corners).max(initial=0))


def side_strip(
    way: Way, half: float, width: float, sign: int, fitting: list[Polygon]
) -> BaseGeometry:
    """An attached sidewalk strip; on a polygon stretch it starts at that side's mapped edge."""
    strip: BaseGeometry = buffer(way.line, sign * (half + width), single_sided=True)
    for (corridor, edge), polygon in zip(
        mapped_stretches(way, half, fitting, width), fitting, strict=True
    ):
        near = side_edge(way.line, polygon, sign, edge + 1)
        mapped = buffer(way.line, sign * (near + width), single_sided=True).difference(
            buffer(way.line, sign * near, single_sided=True)
        )
        strip = strip.difference(corridor).union(mapped.intersection(corridor))
    return strip


def closing(shape: BaseGeometry, distance: float) -> BaseGeometry:
    """The shape with every gap and notch up to 2 * distance wide filled."""
    grown = shape.buffer(distance, join_style="mitre", mitre_limit=MITRE_LIMIT)
    return grown.buffer(-distance, join_style="mitre", mitre_limit=MITRE_LIMIT)


def gap_fill(road: BaseGeometry, walk: BaseGeometry, width: float) -> BaseGeometry:
    """Ground between the road and a separate walk where they are at most width apart."""
    if road.is_empty or walk.is_empty:
        return Polygon()
    # Allow for floating-point rounding when offsets touch at exactly width.
    half = width / 2 + 1e-8
    closed = closing(merge([road, walk]), half)
    return cut(closed, merge([closing(road, half), closing(walk, half)]))


def areal(shape: BaseGeometry) -> BaseGeometry:
    """The polygons of an overlay result; lines and points left by the grid are dropped."""
    parts = polygons([shape])
    # One part is returned as it is; several polygons give one MultiPolygon.
    return cast(BaseGeometry, parts[0] if len(parts) == 1 else shapely.multipolygons(parts))


def merge(shapes: Sequence[BaseGeometry] | GeoArray) -> BaseGeometry:
    return areal(shapely.union_all(shapes, grid_size=GRID))


def cut(shape: BaseGeometry, other: BaseGeometry) -> BaseGeometry:
    return areal(shapely.difference(shape, other, grid_size=GRID))


def common(shape: BaseGeometry, other: BaseGeometry) -> BaseGeometry:
    return areal(shapely.intersection(shape, other, grid_size=GRID))


def parcel_junctions(car: Iterable[Way]) -> defaultdict[int, list[Polygon]]:
    """Local rounding zones by the widest road class at a node with three or more arms."""
    nodes: defaultdict[int, list[tuple[XY, int]]] = defaultdict(list)
    for way in car:
        for i, (node, point) in enumerate(zip(way.nodes, way.line.coords, strict=True)):
            radius = PARCEL_RADIUS.get(way.kind, 4)
            nodes[node].extend([(point, radius)] * (1 if i in (0, len(way.nodes) - 1) else 2))
    zones: defaultdict[int, list[Polygon]] = defaultdict(list)
    for arms in nodes.values():
        if len(arms) >= 3:
            radius = max(radius for _, radius in arms)
            zones[radius].append(cast("Polygon", Point(arms[0][0]).buffer(3 * radius)))
    return zones


def lane_clearance(car: Iterable[Way]) -> BaseGeometry:
    """Reserve room for the original OSM lanes where a parcel narrows."""
    strips: list[BaseGeometry] = []
    for way in car:
        if drivable(way.tags):
            half = lane_offset(way.tags, carriageway_width(way.tags), all(directions(way.tags)))
            strips.append(buffer(way.line, half + LANE_CLEARANCE))
    return merge(strips)


def edge_band(edges: GeoArray, width: float) -> BaseGeometry:
    """Buffer continuous runs so adjacent edge samples share the same offset."""
    # One MultiLineString of the edges merges into one geometry.
    runs = cast(BaseGeometry, shapely.line_merge(shapely.multilinestrings(edges)))
    return runs.buffer(width, quad_segs=4)


def parcel_medians(
    car: Iterable[Way], profiles: Mapping[int, Profile], legacy: Sequence[BaseGeometry]
) -> BaseGeometry:
    """Keep dividers between tagged, opposing carriageways within the ALKIS street area."""
    roads: defaultdict[str, list[tuple[Way, Vec]]] = defaultdict(list)
    for way in car:
        identity = way.tags.get("ref") or way.tags.get("name")
        if way.tags.get("dual_carriageway") == "yes" and identity:
            forward, backward = directions(way.tags)
            if forward != backward:
                travel = np.subtract(way.line.coords[-1], way.line.coords[0]) * (
                    1 if forward else -1
                )
                roads[normalize("NFC", identity)].append((way, travel))
    gaps = []
    for ways in roads.values():
        sides: tuple[list[BaseGeometry], list[BaseGeometry]] = ([], [])
        axis = ways[0][1]
        for way, travel in ways:
            sides[int(travel @ axis < 0)].append(buffer(way.line, profiles[way.id][0]))
        gaps.append(gap_fill(merge(sides[0]), merge(sides[1]), MEDIAN_REACH))
    if not gaps:
        return Polygon()
    divider = cut(merge(gaps), merge(legacy))
    # Trim thin tips and round the grass islands where they end at a crossing.
    return common(divider.buffer(-MEDIAN_CORNER).buffer(MEDIAN_CORNER), divider)


def parking_width(tags: Mapping[str, str], side: str) -> float:
    """Width of a separate roadside bay. A parking lane is already part of the road."""
    kind = tags.get(f"parking:{side}", tags.get("parking:both"))
    if kind != "street_side":
        return 0
    return (
        metric_width(tags.get(f"parking:{side}:width", tags.get("parking:both:width")))
        or PARKING_STRIP_WIDTH
    )


def parcel_surfaces(
    parcels: BaseGeometry,
    car: Sequence[Way],
    walks: Iterable[Way],
    profiles: Mapping[int, Profile],
    junction_fills: list[BaseGeometry],
    mapped_areas: BaseGeometry,
) -> tuple[BaseGeometry, BaseGeometry, BaseGeometry]:
    """Clip the width envelope to the parcel and reserve space for sidewalks."""
    components = polygons([parcels])
    lines = np.array([way.line for way in car], dtype=object)
    tree = shapely.STRtree(lines)
    part_ids, line_ids = tree.query(components, predicate="intersects")
    crosses = shapely.length(shapely.intersection(components[part_ids], lines[line_ids])) > 0
    active = np.isin(np.arange(len(components)), part_ids[crosses])
    # An unclassified component keeps its supplied OSM footprint, or its entire
    # ALKIS outline when there is no more specific vehicle geometry.
    fallback = []
    for part in components[~active]:
        surveyed = common(part, mapped_areas)
        fallback.append(part if surveyed.is_empty else surveyed)
    if not active.any():
        return merge(fallback), Polygon(), Polygon()
    parcels = merge(components[active])
    attached_walks: list[BaseGeometry] | BaseGeometry
    envelope, attached_walks, parking = [], [], []
    for way in car:
        half, left, right, _, fitting = profiles[way.id]
        half_cap = half + PARCEL_WIDTH_MARGIN
        envelope.extend(car_band(way, half_cap, fitting))
        for side, sign, walk in (("left", -1, left), ("right", 1, right)):
            bay = parking_width(way.tags, side)
            if bay:
                parking.append(side_strip(way, half_cap, bay, sign, fitting))
            if walk:
                attached_walks.append(side_strip(way, half_cap + bay, walk[0], sign, fitting))

    sides = ("left", "right")
    widths = np.array(
        [[(sidewalk(w.tags, s, w.kind) or (0, False))[0] for s in sides] for w in car]
    )
    allows_walk = np.array([[sidewalk_tag(w.tags, s) != "no" for s in sides] for w in car])
    paths = shapely.intersection(
        shapely.union_all([w.line for w in walks if w.tags.get("footway") == "sidewalk"]),
        parcels,
    )
    rings = shapely.get_parts(shapely.segmentize(parcels.boundary, PARCEL_EDGE_STEP))
    start: list[Vec] | Vec
    end: list[Vec] | Vec
    start, end = [], []
    for ring in rings:
        coords = shapely.get_coordinates(ring)
        start.extend(coords[:-1])
        end.extend(coords[1:])
    start, end = np.array(start), np.array(end)
    # An array of segment coordinates gives an array of lines.
    edge = cast(GeoArray, shapely.linestrings(np.stack((start, end), axis=1)))
    midpoint = (start + end) / 2
    points = shapely.points(midpoint)
    index = tree.query_nearest(points, all_matches=False)[1]
    nearest = lines[index]
    distances = shapely.line_locate_point(nearest, points)
    foot = shapely.get_coordinates(shapely.line_interpolate_point(nearest, distances))
    ahead = shapely.get_coordinates(
        shapely.line_interpolate_point(
            nearest, np.minimum(distances + 0.05, shapely.length(nearest))
        )
    )
    behind = shapely.get_coordinates(
        shapely.line_interpolate_point(nearest, np.maximum(distances - 0.05, 0))
    )
    right_side = (signed_area(foot, ahead - behind + foot, midpoint) > 0).astype(int)
    width = widths[index, right_side]
    # A mapped sidewalk at the parcel edge supplies the strip. A detached sidewalk
    # farther away keeps its own mesh and can have a grass gap.
    attached = shapely.dwithin(points, paths, PARCEL_SIDEWALK_REACH)
    width = np.where(attached & (width == 0) & allows_walk[index, right_side], FOOTWAY_WIDTH, width)
    band = merge([edge_band(edge[width == w], w) for w in np.unique(width) if w > 0])
    cap = common(parcels, merge(envelope + junction_fills))
    road = cut(cap, cut(band, lane_clearance(car)))
    rounded = [road]
    for radius, zones in parcel_junctions(car).items():
        influence = merge(zones)
        # Crop beyond the influence zone so a temporary edge cannot affect the corner.
        local_road = common(road, influence.buffer(2 * radius))
        closed = local_road.buffer(radius, quad_segs=8).buffer(-radius, quad_segs=8)
        rounded.append(common(closed, influence))
    # Keep one shared border when short collinear edges are removed before triangulation.
    road = common(shapely.simplify(merge(rounded), PARCEL_CURVE_TOLERANCE), parcels)
    bays = cut(common(merge(parking), parcels), road)
    attached_walks = merge(attached_walks)
    # On a narrow parcel, the reserved band may start inside the nominal edge.
    inner_walk = common(band, merge([cap, attached_walks]))
    pedestrian = cut(common(merge([attached_walks, inner_walk]), parcels), merge([road, bays]))
    return merge([road, *fallback]), pedestrian, bays


def build_layers(  # noqa: PLR0912, PLR0915 - one pass over the shared layer state, kept whole
    ways: Sequence[Way],
    area: BaseGeometry,
    mapped: Sequence[Polygon] = (),
    *,
    sidewalk_pavers: bool = False,
    walk_areas: Sequence[BaseGeometry] = (),
    nodes: Mapping[int, dict[str, str]] | None = None,
    parcels: BaseGeometry | None = None,
) -> Layers:
    """Carriageway, driveways, sidewalks, kerb stones and paint inside the area.

    mapped: the carriageway polygons of width rule 1 (see carriageway_areas).
    walk_areas: mapped pedestrian polygons (see walking_areas).
    nodes: tags of the crossing and kerb nodes by id (see node_tags).
    parcels: the union of the ALKIS street areas in local metres.
    One shared paving style covers sidewalks in the world build.
    """
    nodes = nodes or {}
    car = [w for w in ways if w.kind in CAR_ROADS and not w.is_area]
    walks = [
        lend_crossing_tags(w, nodes)
        for w in ways
        if not w.is_area
        and (w.kind == "pedestrian" or w.tags.get("footway") in ("sidewalk", "crossing"))
    ]
    areas: defaultdict[str, list[BaseGeometry]] = defaultdict(list)
    for way in ways:
        if way.is_area and way.line.is_ring:
            kind = "car" if way.kind in CAR_ROADS else "walk"
            if kind == "car" or way.kind in PEDESTRIAN_AREAS:
                areas[kind].append(Polygon(way.line))

    parcels = Polygon() if parcels is None else parcels
    has_parcels = not parcels.is_empty
    shapely.prepare(parcels)
    minor: list[BaseGeometry]
    major, minor, outer, asphalt = list(areas["car"]), [], [], []
    legacy = list(major)
    junction_fills: list[BaseGeometry] = []
    parking_exclusions: list[BaseGeometry] = []
    profiles = {}
    for way in car:
        half, left, right, is_major, fitting = profiles[way.id] = car_profile(way, mapped)
        roadway = car_band(way, half, fitting)
        if has_parcels:
            legacy.extend(roadway)
        covered = Polygon()
        if has_parcels and is_major and parcels.intersects(way.line):
            owned = way.line.intersection(parcels)
            owned_reach = 2 * (half + max((s[0] for s in (left, right) if s), default=0))
            covered = buffer(owned, owned_reach)
            roadway = [cut(shape, covered) for shape in roadway]
        (major if is_major else minor).extend(roadway)
        for side, sign in ((right, 1), (left, -1)):
            if side:
                strip = cut(side_strip(way, half, side[0], sign, fitting), covered)
                outer.append(strip)
                if side[1] and not sidewalk_pavers:
                    asphalt.append(strip)

    def car_widths(way: Way, point: XY) -> tuple[tuple[float, float], tuple[float, float], bool]:
        default, left, right, is_major, fitting = profiles[way.id]
        half = half_width(way.line, 2 * default, polygons_near(fitting, Point(point)))
        out = (half + (right[0] if right else 0), half + (left[0] if left else 0))
        return (half, half), out, is_major

    for is_major, fill, outer_fill in junctions(car, car_widths):
        if fill is not None:
            parking_exclusions.append(fill)
        if fill and has_parcels:
            legacy.append(fill)
            if is_major:
                junction_fills.append(fill)
        if fill and not parcels.covers(fill.centroid):
            (major if is_major else minor).append(fill)
        if outer_fill and not parcels.covers(outer_fill.centroid):
            outer.append(outer_fill)
    carriageway = merge(major)
    flat_verge: BaseGeometry = Polygon()
    median: BaseGeometry = Polygon()
    parking: BaseGeometry = Polygon()
    if has_parcels:
        parcel_road, parcel_walk, parking = parcel_surfaces(
            parcels,
            [w for w in car if profiles[w.id][3]],
            walks,
            profiles,
            junction_fills,
            merge([*areas["car"], *mapped]),
        )
        median = common(parcel_road, parcel_medians(car, profiles, legacy))
        parcel_road = cut(parcel_road, median)
        carriageway = merge([cut(carriageway, parcels), parcel_road, *areas["car"]])
        outer = [cut(merge(outer), parcels), parcel_walk]
        flat_verge = cut(parcels, merge([parcel_road, parcel_walk, parking, median]))

    paint: list[BaseGeometry] | BaseGeometry
    separate, zones, crossings, marked, paint = [*areas["walk"], *walk_areas], [], 0, 0, []
    separate_sidewalks, separate_asphalt, sidewalk_reach = [], [], []
    halves: dict[int, float] = {}
    for way in walks:
        default = CLASS_WIDTHS["pedestrian"] if way.kind == "pedestrian" else FOOTWAY_WIDTH
        half = halves[way.id] = (metric_width(way.tags.get("width")) or default) / 2
        strip = buffer(way.line, half)
        separate.append(strip)
        is_sidewalk = way.tags.get("footway") == "sidewalk"
        if is_sidewalk:
            separate_sidewalks.append(strip)
            # Pair facing edges along the sidewalk. The flat ends keep a path
            # that stops short of an unrelated road from making a connection.
            sidewalk_reach.append(buffer(way.line, half + VERGE_REACH))
        if (
            way.tags.get("footway:surface", way.tags.get("surface")) == "asphalt"
            and not sidewalk_pavers
        ):
            asphalt.append(strip)
            if is_sidewalk:
                separate_asphalt.append(strip)

    for way in [*walks, *lone_crossings(car, walks, nodes, lambda w: profiles[w.id][0])]:
        if zone := kerb_zone(way, halves.get(way.id, FOOTWAY_WIDTH / 2)):
            zones.append(zone)
        if way.tags.get("footway") != "crossing":
            continue
        parking_exclusions.append(buffer(way.line, max(2, halves.get(way.id, 0))))
        if way.line.intersects(carriageway):
            crossings += 1
            if style := markings(way.tags):
                marked += 1
                paint += stripes(way.line, style, carriageway)
    zones += kerb_node_zones(ways, nodes)

    def walk_widths(way: Way, _: XY) -> tuple[tuple[float, float], tuple[float, float], bool]:
        half = halves[way.id]
        return (half, half), (half, half), True

    separate += [fill for _, fill, _ in junctions(walks, walk_widths) if fill]

    walk = merge(separate_sidewalks)
    reach = merge(sidewalk_reach)
    near = common(gap_fill(carriageway, walk, SNAP_GAP), reach)
    verge = merge([cut(common(gap_fill(carriageway, walk, VERGE_REACH), reach), near), median])
    separate.append(near)
    if separate_asphalt:
        asphalt.append(common(near, gap_fill(carriageway, merge(separate_asphalt), SNAP_GAP)))

    pedestrian = cut(merge(outer + separate), carriageway)
    driveway = cut(merge(minor), merge([carriageway, pedestrian]))
    road = merge([carriageway, driveway])
    verge = cut(verge, merge([pedestrian, road]))
    kerb = common(merge([pedestrian, verge]), road.buffer(KERB_WIDTH, join_style="mitre"))
    walk_asphalt = cut(common(pedestrian, merge(asphalt)), kerb)
    paving = cut(pedestrian, merge([walk_asphalt, kerb]))
    verge = cut(verge, kerb)
    paint = common(merge(paint), carriageway)
    parking = cut(parking, merge([road, pedestrian, verge, kerb]))

    # Where a driveway crosses the sidewalk the kerb is lowered (Bordsteinabsenkung).
    driveways = 0
    for way in car:
        if not profiles[way.id][3]:
            crossed = common(buffer(way.line, profiles[way.id][0]), pedestrian)
            if not crossed.is_empty:
                zones.append((crossed, DRIVEWAY_KERB))
                driveways += 1

    centrelines = {
        "major": sum(w.line.intersection(area).length for w in car if profiles[w.id][3]),
        "minor": sum(w.line.intersection(area).length for w in car if not profiles[w.id][3]),
    }
    return Layers(
        common(carriageway, area),
        common(driveway, area),
        common(paving, area),
        common(walk_asphalt, area),
        common(kerb, area),
        common(paint, area),
        Kerbs(tuple(zones)),
        crossings,
        marked,
        centrelines,
        common(verge, area),
        driveways,
        [(way.line, profiles[way.id][0]) for way in car],
        cut(common(flat_verge, area), merge([road, pedestrian, verge, kerb])),
        common(parking, area),
        common(merge(parking_exclusions), area),
    )


def polygons(geometries: Sequence[BaseGeometry] | GeoArray) -> GeoArray:
    parts = shapely.get_parts(np.asarray(geometries, dtype=object))
    return cast(GeoArray, parts[(shapely.get_type_id(parts) == 3) & (shapely.area(parts) > 0)])


def tiles(bounds: Sequence[float] | Vec) -> Iterator[Tile]:
    """Corners of the TILE squares, aligned with the terrain grid, that overlap the bounds."""
    x0, z0, x1, z1 = bounds
    first = [math.floor((value + EXTENT) / TILE) for value in (x0, z0)]
    last = [math.floor((value + EXTENT) / TILE) for value in (x1, z1)]
    for i in range(first[0], last[0] + 1):
        for j in range(first[1], last[1] + 1):
            yield (i * TILE - EXTENT, j * TILE - EXTENT)


def tile_box(tile: Tile) -> Polygon:
    x0, z0 = tile
    return box(x0, z0, x0 + TILE, z0 + TILE)


def ramp_cuts(shape: BaseGeometry, kerbs: Kerbs) -> list[BaseGeometry]:
    """At most 3 pieces of the shape: in the lowered zones, on their ramps and beyond."""
    if not kerbs.zones or shape.is_empty:
        return [shape]
    # Clip the unions to the shape first: the overlay then stays local and cheap.
    zones, ring, ramps = (shapely.clip_by_rect(part, *shape.bounds) for part in kerbs.regions)
    pieces = (
        shapely.intersection(shape, zones, grid_size=GRID),
        shapely.intersection(shape, ring, grid_size=GRID),
        shapely.difference(shape, ramps, grid_size=GRID),
    )
    return [piece for piece in pieces if not piece.is_empty]


def millimetres(values: ArrayLike) -> NDArray[np.int16]:
    return cast(NDArray[np.int16], np.rint(np.asarray(values) / LIFT_UNIT).astype("<i2"))


def local(tile: Tile, points: np.ndarray) -> NDArray[np.int64]:
    """Tile-local centimetres of world points (n, 2)."""
    scaled = np.rint((points - np.asarray(tile)) * POSITION_SCALE)
    return cast(NDArray[np.int64], np.clip(scaled, 0, TILE * POSITION_SCALE).astype(np.int64))


def surface(
    shapes: Sequence[BaseGeometry] | GeoArray, tile: Tile, lift: Lift, across: Across | None = None
) -> Part | None:
    """Mesh of the shape inside the tile, or None. Collapsed triangles are dropped.

    across, if given, maps world x and z to the (offset, half width) columns of Mesh.across.
    """
    return triangulate(clip_surfaces(shapes, tile_box(tile)), tile, lift, across)


def clip_surfaces(shapes: Sequence[BaseGeometry] | GeoArray, window: BaseGeometry) -> GeoArray:
    return polygons(shapely.intersection(shapes, window, grid_size=GRID))


def triangulate(
    pieces: GeoArray, tile: Tile, lift: Lift, across: Across | None = None
) -> Part | None:
    """Triangulate parts that share the same snapped tile boundaries."""
    if not len(pieces):
        return None
    triangles = shapely.get_parts(shapely.constrained_delaunay_triangles(pieces))
    corners = shapely.get_coordinates(triangles).reshape(-1, 4, 2)[:, :3].reshape(-1, 2)
    keys, inverse = np.unique(local(tile, corners), axis=0, return_inverse=True)
    indices = inverse.reshape(-1, 3)
    signed = signed_area(*(keys[indices[:, k]] for k in range(3)))
    indices = indices[signed != 0]
    flip = signed[signed != 0] > 0
    indices[flip] = indices[flip][:, [0, 2, 1]]
    world = np.asarray(tile) + keys / POSITION_SCALE
    found = keys.astype("<u2"), millimetres(lift(world[:, 0], world[:, 1])), indices
    if across is None:
        return found
    return *found, across(world[:, 0], world[:, 1])


def offsets(axes: Sequence[tuple[BaseGeometry, float]]) -> Across:
    """(offset, half width) in centimetres from the nearest car way, for Mesh.across."""
    lines = np.asarray([line for line, _ in axes], dtype=object)
    halves = np.asarray([half for _, half in axes])
    tree = shapely.STRtree(lines)

    def across(x: Vec, z: Vec) -> NDArray[np.int16]:
        points = shapely.points(x, z)
        index = tree.query_nearest(points, all_matches=False)[1]
        nearest = lines[index]
        at = shapely.line_locate_point(nearest, points)
        # A negative distance would count from the far end, so clamp to the line.
        before = np.maximum(at - 0.01, 0)
        after = np.minimum(at + 0.01, shapely.length(nearest))
        before = shapely.get_coordinates(shapely.line_interpolate_point(nearest, before))
        after = shapely.get_coordinates(shapely.line_interpolate_point(nearest, after))
        foot = shapely.get_coordinates(shapely.line_interpolate_point(nearest, at))
        direction = after - before
        offset = np.column_stack((x, z)) - foot
        side = np.sign(direction[:, 0] * offset[:, 1] - direction[:, 1] * offset[:, 0])
        distance = side * np.hypot(offset[:, 0], offset[:, 1])
        return np.column_stack(
            (np.rint(distance * 100), np.maximum(1, np.rint(halves[index] * 100)))
        ).astype("<i2")

    return across


def walking(x: Vec, _: Vec) -> NDArray[np.int16]:
    return np.zeros((len(x), 2), "<i2")


def runs(points: Vec, road: BaseGeometry) -> Iterator[tuple[Vec, bool]]:
    """Split a polyline where its segments change between kerb and skirt."""
    middle = (points[1:] + points[:-1]) / 2
    # An array of points gives an array of flags.
    on_road = cast(NDArray[np.bool_], shapely.dwithin(shapely.points(middle), road, 0.005))
    start = 0
    for k in range(1, len(on_road) + 1):
        if k == len(on_road) or on_road[k] != on_road[start]:
            yield points[start : k + 1], bool(on_road[start])
            start = k


def owned(points: Vec, tile: Tile) -> Iterator[Vec]:
    """Split a polyline into the pieces this tile owns.

    A segment on the east or south side of the tile lies on the west or north side of the
    next tile too; only that next tile keeps it, so no wall is built twice.
    """
    far = np.asarray(tile) + TILE
    on_far = np.isclose(points, far, rtol=0, atol=1e-6)
    shared = (on_far[1:] & on_far[:-1]).any(axis=1)
    start = 0
    for k in [*np.flatnonzero(shared).tolist(), len(shared)]:
        if k > start:
            yield points[start : k + 1]
        start = k + 1


def edge_runs(
    lines: BaseGeometry, tile: Tile, raised: BaseGeometry, road: BaseGeometry, kerbs: Kerbs
) -> Edges | None:
    """Edges of the raised surfaces inside the tile, or None."""
    clipped = shapely.intersection(lines, tile_box(tile), grid_size=GRID)
    found: list[tuple[np.ndarray, np.ndarray, bool]] = []
    parts = shapely.get_parts(shapely.line_merge(clipped))
    pieces = (
        piece
        for line in parts[shapely.get_type_id(parts) == 1]
        for piece in owned(shapely.get_coordinates(line), tile)
    )
    for points in pieces:
        for piece_run, kerb in runs(points, road):
            run = piece_run
            # Keep the raised surface on the right of the run.
            mid = len(run) // 2
            (px, pz), (qx, qz) = run[mid - 1], run[mid]
            length = math.hypot(qx - px, qz - pz)
            left_x = (px + qx) / 2 - 0.02 * (qz - pz) / length
            left_z = (pz + qz) / 2 + 0.02 * (qx - px) / length
            if shapely.contains_xy(raised, left_x, left_z):
                run = run[::-1]
            keys = local(tile, run)
            top = millimetres(kerbs.lift(run[:, 0], run[:, 1]))
            found.append((keys.astype("<u2"), top, kerb))
    return Edges(tile, found) if found else None


def edge_lines(layers: Layers) -> BaseGeometry:
    """The raised edges, split at tagged kerbs so the ramps get vertices."""
    lines = layers.raised.boundary
    if not layers.kerbs.zones:
        return lines
    return shapely.union_all(ramp_cuts(lines, layers.kerbs))


def coplanar_parts(
    road: GeoArray, verge: GeoArray, window: BaseGeometry
) -> tuple[GeoArray, GeoArray]:
    """Node the two tile outlines together so either side uses the same centimetre grid."""
    road, verge = clip_surfaces(road, window), clip_surfaces(verge, window)
    if not (len(road) and len(verge)):
        return road, verge
    paved, grass = merge(road), merge(verge)
    outlines = shapely.union_all([paved.boundary, grass.boundary], grid_size=GRID)
    faces = shapely.get_parts(shapely.polygonize(shapely.get_parts(outlines)))
    samples = shapely.point_on_surface(faces)
    on_road = shapely.covers(paved, samples)
    return faces[on_road], faces[~on_road & shapely.covers(grass, samples)]


def mesh_layers(layers: Layers) -> tuple[list[Mesh], list[Edges]]:
    """Surface meshes per tile and material, and the raised edges per tile."""

    def constant(value: float) -> Lift:
        return lambda x, z: np.full(np.shape(x), value)

    def raised_parts(shape: BaseGeometry) -> GeoArray:
        # Split the ramps before cutting tiles so both sides clip the same boundaries.
        return polygons(ramp_cuts(shape, layers.kerbs))

    def area_only(x: Vec, _z: Vec) -> NDArray[np.int16]:
        # A positive half width distinguishes vehicle areas without a mapped axis.
        return np.tile(np.array([0, 1], "<i2"), (len(x), 1))

    road = layers.road
    across = offsets(layers.axes) if layers.axes else area_only
    raised_lift = layers.kerbs.lift
    road_parts, verge_parts = polygons([road]), polygons([layers.flat_verge])
    flat = constant(ROAD_LIFT)
    surfaces = [
        ("paving", raised_parts(layers.paving), raised_lift, None),
        ("paving", polygons([layers.parking]), flat, None),
        ("asphalt", raised_parts(layers.walk_asphalt), raised_lift, walking),
        ("concrete", raised_parts(layers.kerb), raised_lift, None),
        ("concrete", polygons([layers.concrete]), flat, None),
        ("paint", polygons([layers.paint]), constant(ROAD_LIFT + PAINT_LIFT), None),
        ("grass", raised_parts(layers.verge), raised_lift, None),
    ]
    nonempty = [
        shapes for shapes in (road_parts, verge_parts, *(s[1] for s in surfaces)) if len(shapes)
    ]
    if not nonempty:
        return [], []
    raised = layers.raised
    shapely.prepare(raised)
    shapely.prepare(road)
    lines = edge_lines(layers)
    meshes: list[Mesh] = []
    edges: list[Edges] = []
    for tile in sorted(tiles(shapely.total_bounds(np.concatenate(nonempty)))):
        parts: defaultdict[str, list[Part]] = defaultdict(list)
        paved, grass = coplanar_parts(road_parts, verge_parts, tile_box(tile))
        if found := triangulate(paved, tile, flat, across):
            parts["asphalt"].append(found)
        for material, shapes, lift, offset in surfaces:
            if found := surface(shapes, tile, lift, offset):
                parts[material].append(found)
        if found := triangulate(grass, tile, flat):
            parts["grass"].append(found)
        for material in MATERIALS:
            if parts[material]:
                meshes.append(Mesh(tile, material, *join(parts[material])))
        if edge := edge_runs(lines, tile, raised, road, layers.kerbs):
            edges.append(edge)
    return meshes, edges


def join(
    parts: Sequence[Part],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
    """One mesh from (positions, lifts, indices[, across]) parts of one material."""
    offset, shifted = 0, []
    for part in parts:
        shifted.append(part[2] + offset)
        offset += len(part[0])
    joined = [np.concatenate([part[k] for part in parts]) for k in (0, 1)]
    across = np.concatenate([part[3] for part in parts]) if len(parts[0]) == 4 else None
    # The two joined columns are the positions and the lifts.
    return cast(
        tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray | None],
        (*joined, np.concatenate(shifted), across),
    )


def pad(data: bytes, filler: bytes = b"\0") -> bytes:
    return data + filler * (-len(data) % 4)


def vertex_bytes(positions: np.ndarray, lifts: np.ndarray) -> bytes:
    """Vertices as differences: x and z as uint16 centimetres, lift as int16 millimetres."""
    columns = (positions.astype("<u2"), lifts.astype("<i2").astype("<u2"))
    return pad(pack_deltas(np.column_stack(columns)))


def index_bytes(indices: np.ndarray, size: int) -> bytes:
    """Corners of the triangles as differences: one column, or two for the halves of 32 bits."""
    halves = indices.astype(f"<u{size}").ravel().view("<u2").reshape(-1, size // 2)
    return pad(pack_deltas(halves))


def encode(
    meshes: Iterable[Mesh],
    edges: Iterable[Edges],
    stats: dict[str, object],
    materials: Sequence[str] = MATERIALS,
) -> bytes:
    """RDS1 file: magic, JSON length, JSON header (UTF-8), then the buffers it points to."""
    body = bytearray()
    mesh_entries: list[MeshEntry] = []
    edge_entries: list[EdgeEntry] = []
    for mesh in meshes:
        index_size = 2 if len(mesh.positions) <= 65535 else 4
        mesh_entries.append(
            {
                "x": mesh.tile[0],
                "z": mesh.tile[1],
                "material": mesh.material,
                "vertices": len(mesh.positions),
                "triangles": len(mesh.indices),
                "indexBytes": index_size,
                "across": mesh.across is not None,
                "offset": len(body),
            }
        )
        body += vertex_bytes(mesh.positions, mesh.lifts)
        body += index_bytes(mesh.indices, index_size)
        if mesh.across is not None:
            body += pad(pack_deltas(mesh.across.astype("<i2")))
    for edge in edges:
        table = np.array([(len(points), int(not kerb)) for points, _, kerb in edge.runs], "<u2")
        points = np.concatenate([points for points, _, _ in edge.runs])
        tops = np.concatenate([top for _, top, _ in edge.runs])
        edge_entries.append(
            {
                "x": edge.tile[0],
                "z": edge.tile[1],
                "runs": len(edge.runs),
                "points": len(points),
                "offset": len(body),
            }
        )
        body += pad(pack_deltas(table)) + vertex_bytes(points, tops)
    header: Header = {
        "format": FORMAT,
        "tileSize": TILE,
        "positionUnit": 1 / POSITION_SCALE,
        "liftUnit": LIFT_UNIT,
        "edgeBottoms": [ROAD_LIFT, -SKIRT_DEPTH],
        "edgeMaterial": "concrete",
        "materials": list(materials),
        "meshes": mesh_entries,
        "edges": edge_entries,
        "stats": stats,
    }
    text = pad(json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode(), b" ")
    return MAGIC + struct.pack("<I", len(text)) + text + bytes(body)


def read_vertices(body: memoryview, offset: int, count: int) -> tuple[np.ndarray, np.ndarray]:
    vertices = unpack_deltas(body, offset, count, 3)
    return vertices[:, :2], vertices[:, 2].astype("<i2")


def decode(data: bytes) -> tuple[Header, list[Mesh], list[Edges]]:
    if data[:4] != MAGIC:
        raise ValueError("Not a roads file (RDS1)")
    (length,) = struct.unpack_from("<I", data, 4)
    header: Header = json.loads(data[8 : 8 + length].decode("utf-8"))
    if header["format"] != FORMAT:
        raise ValueError(f"Found roads format {header['format']}, expected {FORMAT}")
    body = memoryview(data)[8 + length :]
    meshes: list[Mesh] = []
    edges: list[Edges] = []
    for entry in header["meshes"]:
        offset, count = entry["offset"], entry["vertices"]
        positions, lifts = read_vertices(body, offset, count)
        offset += len(pad(b"\0" * (count * 6)))
        corners, size = entry["triangles"] * 3, entry["indexBytes"]
        halves = np.ascontiguousarray(unpack_deltas(body, offset, corners, size // 2))
        indices = halves.view(f"<u{size}").reshape(-1, 3)
        offset += len(pad(b"\0" * (corners * size)))
        across = None
        if entry["across"]:
            across = unpack_deltas(body, offset, count, 2).astype("<i2")
        tile = (entry["x"], entry["z"])
        meshes.append(Mesh(tile, entry["material"], positions, lifts, indices, across))
    for edge_entry in header["edges"]:
        offset = edge_entry["offset"]
        table = unpack_deltas(body, offset, edge_entry["runs"], 2)
        offset += len(pad(b"\0" * (edge_entry["runs"] * 4)))
        points, tops = read_vertices(body, offset, edge_entry["points"])
        ends = np.cumsum(table[:, 0])
        runs_ = [
            (points[end - count : end], tops[end - count : end], kind == 0)
            for (count, kind), end in zip(table.tolist(), ends.tolist(), strict=True)
        ]
        edges.append(Edges((edge_entry["x"], edge_entry["z"]), runs_))
    return header, meshes, edges


class SurfaceHeight:
    """Height of the draped road surfaces at (x, z): terrain triangle height plus lift.

    The loader cuts every triangle along the terrain triangles, so this is the height of
    the drawn surface. Where surfaces overlap (paint on asphalt) the highest one counts.
    """

    def __init__(self, meshes: Sequence[Mesh], ground: Ground) -> None:
        self.ground = ground
        self.xz = np.concatenate([m.xz()[m.indices] for m in meshes])
        self.lifts = np.concatenate([m.lifts[m.indices] * LIFT_UNIT for m in meshes])
        # An array of rings gives an array of triangles.
        self.tree = shapely.STRtree(cast(GeoArray, shapely.polygons(self.xz[:, [0, 1, 2, 0]])))

    def height(self, x: float, z: float) -> float | None:
        best = None
        for index in self.tree.query(Point(x, z), predicate="intersects"):
            (ax, az), (bx, bz), (cx, cz) = self.xz[index]
            det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
            u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det
            v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det
            lift = u * self.lifts[index, 0] + v * self.lifts[index, 1]
            lift += (1 - u - v) * self.lifts[index, 2]
            best = lift if best is None else max(best, lift)
        return None if best is None else float(self.ground.heights([x], [z])[0] + best)


def with_concrete(layers: Layers, concrete: BaseGeometry) -> Layers:
    """Draw the concrete of the bridges where neither street nor sidewalk covers it."""
    if concrete.is_empty:
        return layers
    street = merge([layers.road, layers.paving, layers.walk_asphalt, layers.kerb, layers.parking])
    return replace(
        layers,
        concrete=cut(concrete, street),
        verge=cut(layers.verge, concrete),
        flat_verge=cut(layers.flat_verge, concrete),
    )


def road_layers(
    elements: Sequence[OsmElement],
    alkis: Path | None = None,
    concrete: BaseGeometry | None = None,
) -> Layers:
    """The road layers of the playable area, with district archives when supplied.

    concrete: the tops and walls of the bridges, see street_ground.level.
    """
    area = area_shape()
    ways = read_ways(elements, area)
    # Leave room to classify and round kerbs across the edge before clipping the mesh.
    parcels = None
    if alkis is not None:
        axes = [w.line for w in ways if drivable(w.tags)]
        parcels = merge(
            [read_parcels(alkis, area.buffer(30), street_axes=axes), bridge_area(elements)]
        )
    layers = build_layers(
        ways,
        area,
        carriageway_areas(elements, area),
        sidewalk_pavers=True,
        walk_areas=walking_areas(elements, area),
        nodes=node_tags(elements),
        parcels=parcels,
    )
    return with_concrete(layers, concrete or Polygon())


def build_roads(osm_path: Path) -> tuple[bytes, dict[str, object]]:
    """roads.bin bytes and the counts for the playable area."""
    return roads_file(road_layers(json.loads(osm_path.read_text(encoding="utf-8"))["elements"]))


def roads_file(layers: Layers) -> tuple[bytes, dict[str, object]]:
    """roads.bin bytes and the counts of the layers."""
    meshes, edges = mesh_layers(layers)
    raised = layers.raised
    kerb_lines = raised.boundary.intersection(layers.road.buffer(0.005))
    stats: dict[str, object] = {
        "carriagewayKm": round(layers.centrelines["major"] / 1000, 3),
        "drivewayKm": round(layers.centrelines["minor"] / 1000, 3),
        "carriagewayM2": round(layers.carriageway.area, 1),
        "drivewayM2": round(layers.driveway.area, 1),
        "sidewalkM2": round(raised.area - layers.verge.area, 1),
        "vergeM2": round(layers.verge.area + layers.flat_verge.area, 1),
        "kerbKm": round(kerb_lines.length / 1000, 3),
        "crossings": layers.crossings,
        "markedCrossings": layers.marked,
        "loweredKerbs": sum(height < KERB_HEIGHT for _, height in layers.kerbs.zones)
        - layers.driveways,
        "loweredDriveways": layers.driveways,
        "vertices": sum(len(mesh.positions) for mesh in meshes),
        "triangles": sum(len(mesh.indices) for mesh in meshes),
        "edgePoints": sum(len(points) for edge in edges for points, _, _ in edge.runs),
    }
    return encode(meshes, edges, stats), stats
