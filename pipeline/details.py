# SPDX-License-Identifier: GPL-3.0-or-later
"""Roof overhangs, parapets, plinths and wall shading data for buildings.glb."""

import math
from collections import Counter
from collections.abc import Container, Iterable, Iterator, Mapping, Sequence
from itertools import chain, pairwise
from typing import TYPE_CHECKING, NamedTuple

import numpy as np
from numpy.typing import ArrayLike, NDArray
from shapely import STRtree, make_valid, orient_polygons, union_all
from shapely.geometry import Point, Polygon
from shapely.geometry.base import BaseGeometry

from .buildings import (
    Building,
    Face,
    Ring,
    Rings,
    Shell,
    Triangulated,
    horizontal_polygon,
    polygon_parts,
)
from .rasters import Orthophoto, linear_rgba

if TYPE_CHECKING:
    # glb.py imports this module, so the mesh type is only imported for type checks.
    from .glb import Mesh

Vec = NDArray[np.float64]
# Linear RGBA bytes of a vertex colour.
Rgba = tuple[int, ...]
# A corner key: the facade u of a parapet corner, or the colour of a roof detail.
Key = tuple[float | Rgba, ...]
# Direction-free key of a ring edge.
Edge = frozenset[tuple[float, ...]]
# A trimmed ring: points, outward normals, moved points and the open edges.
Trim = tuple[Vec, Vec, list[Vec], list[tuple[int, int]]]
# A part of an edge, from 0 at its start to 1 at its end.
Span = tuple[float, float]


class Strip(NamedTuple):
    """An open part of a roof edge: its inner and outer corners, and which ends need a cap.

    `cuts` counts the ends that stop inside the edge, because a neighbour begins there.
    """

    edge: int
    inner: tuple[Vec, Vec]
    outer: tuple[Vec, Vec]
    outward: Vec
    capped: tuple[bool, bool]
    cuts: int


OVERHANG = 0.4
FASCIA = 0.12
# Free height below the board, so that the ridge cap of a lower roof fits under it.
CLEARANCE = 0.12
# How far out a high neighbour closes an edge: the overhang, its gutter and a little air.
REACH = 0.5
# Contacts thinner than twice this are gaps of the survey, not neighbours.
SLIVER = 0.02
# The normal of a face that stands upright rises less than this.
UPRIGHT = 1e-3
# A shorter piece of overhang would hang alone and is left out.
SHORTEST = 0.5
# A piece that neighbours cut off at both ends looks like a stub up to this length.
SHORTEST_CUT = 1.6
# Two edges whose directions have a smaller product run back beside each other, within 3 degrees.
BACK = -math.cos(math.radians(3))
PARAPET_HEIGHT = 0.3
PARAPET_WIDTH = 0.2
PLINTH_HEIGHT = 0.4
PLINTH_PROUD = 0.05
PLINTH_DEPTH = 0.3
PLINTH_SHADE = 0.6
GROUND_AO = 0.35
GROUND_FALLOFF = 1.5
GROUND_CUTS = ()
EAVE_AO = 0.25
EAVE_BAND = 0.6
FLAT = math.cos(math.radians(5))
TOLERANCE = 0.1
PROBE = 0.2
MITER_LIMIT = 3
UP = np.array([0.0, 0.0, 1.0])
QUAD = [(0, 1, 2), (0, 2, 3)]
# The roof material is opaque. Its alpha carries the DOP40 sample status.
ROOF_FALLBACK = (*linear_rgba([128, 128, 128])[:3], 254)
# Accessory colours are already linear. Alpha 253 marks untextured roof details.
ZINC = (91, 94, 98, 253)
LEAD = (39, 43, 48, 253)
RIDGE = (83, 39, 28, 253)
MASONRY = (128, 66, 45, 253)
DORMER = (178, 162, 139, 253)
GLASS = (26, 45, 66, 253)


def weighted_median(values: ArrayLike, weights: Sequence[float]) -> int:
    """Return the lowest value that reaches half of the total weight."""
    order = np.argsort(values, kind="stable")
    reached = np.cumsum(np.asarray(weights, dtype="float64")[order]) * 2 >= np.sum(weights)
    return int(np.asarray(values)[order][np.argmax(reached)])


def building_roof_color(samples: Sequence[bytes | None], areas: Sequence[float]) -> Rgba:
    """Colour for roof faces without a DOP sample: the area-weighted median of the sampled faces."""
    sampled = [
        (sample, area) for sample, area in zip(samples, areas, strict=True) if sample is not None
    ]
    if not sampled:
        return ROOF_FALLBACK
    colours = np.array([list(sample[:3]) for sample, _ in sampled])
    weights = [area for _, area in sampled]
    return (*(weighted_median(colours[:, c], weights) for c in range(3)), 255)


def storey_count(eave: float, height: float) -> int:
    if height < 3.5:
        return 0
    return max(1, round((eave - 0.5) / 2.9))


def eave_height(building: Building, roofs: Sequence[Rings]) -> float:
    # The largest roof face carries the main eave; dormers and annexes are smaller.
    largest = max(roofs, key=lambda rings: horizontal_polygon(rings).area)
    return min(h for _, _, h in largest[0]) - building.base


def area_vector(points: Vec | Sequence[Vec]) -> Vec:
    shifted = np.asarray(points, dtype="float64") - points[0]
    return np.cross(shifted, np.roll(shifted, -1, axis=0)).sum(axis=0)


def plane_normal(ring: Ring | Vec) -> Vec:
    normal = area_vector(np.asarray(ring, dtype="float64"))
    return normal / np.linalg.norm(normal)


def eave_ambient(v: Vec, eave: float | None) -> Vec:
    value = np.ones_like(v)
    if eave is not None:
        value *= 1 - EAVE_AO * np.clip((v - eave + EAVE_BAND) / EAVE_BAND, 0, 1)
    return value


def grey(values: ArrayLike) -> list[tuple[int, int, int, int]]:
    return [(g, g, g, 255) for g in np.rint(np.asarray(values) * 255).astype(int).tolist()]


class Indexed:
    """Collects polygons and shares corners that have the same position and key."""

    points: list[Vec]
    keys: list[Key]
    faces: list[Face]
    lookup: dict[tuple[object, ...], int]

    def __init__(self, points: Iterable[ArrayLike] = ()) -> None:
        self.points, self.keys, self.faces, self.lookup = [], [], [], {}
        # Keep every given point so that existing face indices stay valid.
        for given in points:
            point = np.asarray(given, dtype="float64")
            self.lookup.setdefault(tuple(np.round(point, 4).tolist()), len(self.points))
            self.points.append(point)
            self.keys.append(())

    def index(self, point: ArrayLike, key: Key = ()) -> int:
        point = np.asarray(point, dtype="float64")
        name = (*np.round(point, 4).tolist(), *key)
        if name not in self.lookup:
            self.lookup[name] = len(self.points)
            self.points.append(point)
            self.keys.append(key)
        return self.lookup[name]

    def polygon(
        self, points: Sequence[Vec], keys: Sequence[Key] | None = None, want: Vec | None = None
    ) -> None:
        """Add a convex polygon as a fan; flip it when it does not face `want`."""
        keys = keys or [()] * len(points)
        corners = list(zip(points, keys, strict=True))
        # Reverse the corners rather than the triangles, so new corners are used in index order.
        if want is not None and area_vector(points) @ want < 0:
            corners = corners[:1] + corners[:0:-1]
        index = list(dict.fromkeys(self.index(p, k) for p, k in corners))
        # A convex piece repeats a corner only where a cut passes through it.
        self.faces.extend((index[0], index[k], index[k + 1]) for k in range(1, len(index) - 1))

    def array(self) -> Vec:
        return np.asarray(self.points, dtype="float64").reshape(-1, 3)


def miter(point: Vec, e1: Vec, o1: Vec, s1: float, e2: Vec, o2: Vec, s2: float) -> Vec:
    """Corner where the incoming edge, moved s1 along o1, meets the outgoing edge moved s2."""
    denominator = e1 @ o2
    if abs(denominator) < 1e-6:
        return point + o1 * (s1 if abs(s1) >= abs(s2) else s2)
    t = (s2 - s1 * (o1 @ o2)) / denominator
    corner: Vec = point + s1 * o1 + t * e1
    if np.linalg.norm(corner - point) > MITER_LIMIT * max(abs(s1), abs(s2)):
        return point + s1 * o1 + s2 * o2
    return corner


def flat_direction(outward: Vec) -> Vec:
    """The way out of an edge on the map, 1 m long."""
    return outward[:2] / max(math.hypot(*outward[:2]), 1e-12)


def beside(a: Vec, b: Vec, outward: Vec, boundary: BaseGeometry) -> Point | None:
    """The place just outside the middle of an edge, or None for an edge inside the outline."""
    for point in (a, (a + b) / 2, b):
        if boundary.distance(Point(point[:2])) > TOLERANCE:
            return None
    return Point((a[:2] + b[:2]) / 2 + PROBE * flat_direction(outward))


def exposed(a: Vec, b: Vec, outward: Vec, boundary: BaseGeometry, footprints: STRtree) -> bool:
    """True when the edge runs along the outline and no footprint lies just outside it."""
    probe = beside(a, b, outward, boundary)
    return probe is not None and len(footprints.query(probe, predicate="intersects")) == 0


def ring_frame(points: Vec, normal: Vec) -> tuple[Vec, Vec]:
    """The direction of each edge of a ring, and the way out of the ring beside it."""
    directions = np.roll(points, -1, axis=0) - points
    directions /= np.linalg.norm(directions, axis=1)[:, None]
    outward = np.cross(directions, normal)
    outward /= np.linalg.norm(outward, axis=1)[:, None]
    return directions, outward


def trim_ring(
    ring: Ring, normal: Vec, shift: float, boundary: BaseGeometry, footprints: STRtree
) -> Trim:
    """Edges of a ring that face open ground, and the ring moved `shift` out at those edges."""
    points = np.asarray(ring, dtype="float64")
    directions, outward = ring_frame(points, normal)
    count = len(points)
    flags = [
        exposed(points[i], points[(i + 1) % count], outward[i], boundary, footprints)
        for i in range(count)
    ]
    shifts = [shift if flag else 0 for flag in flags]
    moved = [
        miter(points[k], directions[k - 1], outward[k - 1], shifts[k - 1], *edge, shifts[k])
        for k, edge in enumerate(zip(directions, outward, strict=True))
    ]
    edges = [(i, (i + 1) % count) for i, flag in enumerate(flags) if flag]
    return points, outward, moved, edges


class Plane(NamedTuple):
    """A roof plane: a point on it and its normal."""

    point: Vec
    normal: Vec

    def height(self, x: float, y: float) -> float:
        across = (x - self.point[0]) * self.normal[0] + (y - self.point[1]) * self.normal[1]
        return float(self.point[2] - across / self.normal[2])


def above(part: BaseGeometry, high: Plane, low: Plane, room: float) -> BaseGeometry:
    """The part of a small area where `high` lies less than `room` below `low`, or above it."""
    if part.area == 0:
        return Polygon()
    west, south, east, north = part.bounds
    frame = [np.array(p) for p in ((west, south), (east, south), (east, north), (west, north))]
    # Corners with the excess height as z, so the cut at z = 0 is where the two planes cross.
    excess = [np.array([*p, high.height(*p) - low.height(*p) + room]) for p in frame]
    cut = clip(excess, 0, True)
    return part.intersection(Polygon([p[:2] for p in cut])) if len(cut) > 2 else Polygon()


def roof_planes(roofs: Iterable[Rings]) -> list[tuple[BaseGeometry, Plane]]:
    """The outline and the plane of each roof face that has a height over a place on the map."""
    planes = [(rings, Plane(np.asarray(rings[0][0]), plane_normal(rings[0]))) for rings in roofs]
    return [
        (make_valid(horizontal_polygon(rings)), plane)
        for rings, plane in planes
        if abs(plane.normal[2]) >= UPRIGHT
    ]


def solid_parts(area: BaseGeometry) -> Iterator[Polygon]:
    """The parts of an area that are thicker than a gap of the survey, a little thinner."""
    yield from polygon_parts(area.buffer(-SLIVER, join_style="mitre"))


def lone_pieces(strips: Sequence[Strip]) -> set[int]:
    """The ids of the overhangs that touch no others and are together too short to look right.

    A piece that is cut off at both ends must be longer than the whole overhang of a small roof.
    """
    ends = np.array([strip.inner for strip in strips]).reshape(-1, 2, 3)
    apart = np.abs(ends[:, None, :, None] - ends[None, :, None, :]).max(axis=4).min(axis=(2, 3))
    # Each overhang takes the lowest number among those it touches, until nothing changes.
    group = np.arange(len(strips))
    while True:
        lowest = np.where(apart < TOLERANCE, group, len(strips)).min(axis=1, initial=len(strips))
        if np.array_equal(lowest, group):
            break
        group = lowest
    lengths = np.bincount(group, np.linalg.norm(ends[:, 1] - ends[:, 0], axis=1))
    cuts = np.bincount(group, [strip.cuts for strip in strips])
    lone = lengths < np.where(cuts >= 2, SHORTEST_CUT, SHORTEST)
    return {id(strip) for strip, k in zip(strips, group, strict=True) if lone[k]}


class RoofPlan:
    """The overhangs of all houses, planned one house after the other.

    A roof edge gets an overhang where the houses beside it are lower. Two overhangs never share
    a place at one height: the later house ends its own where the earlier one begins.
    `strips` holds the result: for each house its pitched roof faces, and for each face its rings.
    """

    def __init__(self, buildings: Sequence[Building], shells: Sequence[Shell]) -> None:
        self.buildings, self.shells = buildings, shells
        self.shapes = [building.footprint for building in buildings]
        self.footprints = STRtree(self.shapes)
        self.roofs = [roof_planes([rings for _, rings in roofs]) for _, roofs in shells]
        self.laid: list[list[tuple[BaseGeometry, Plane]]] = [[] for _ in buildings]
        self.strips = [self.plan(house) for house in range(len(buildings))]

    def plan(self, house: int) -> dict[int, list[list[Strip]]]:
        strips: dict[int, list[list[Strip]]] = {}
        for k, (_, rings) in enumerate(self.shells[house][1]):
            normal = plane_normal(rings[0])
            if abs(normal[2]) < FLAT:
                strips[k] = [self.ring_strips(ring, normal, house) for ring in rings]
        lone = lone_pieces([*chain.from_iterable(chain.from_iterable(strips.values()))])
        strips = {
            k: [[strip for strip in ring if id(strip) not in lone] for ring in ringed]
            for k, ringed in strips.items()
        }
        for k, ringed in strips.items():
            normal = plane_normal(self.shells[house][1][k][1][0])
            if abs(normal[2]) >= UPRIGHT:
                self.laid[house] += [
                    (make_valid(Polygon([p[:2] for p in (*inner, *outer[::-1])])), Plane(p, normal))
                    for _, inner, outer, *_ in chain.from_iterable(ringed)
                    for p in inner[:1]
                ]
        return strips

    def blocked(self, house: int, area: Polygon, underside: Plane) -> Iterator[BaseGeometry]:
        """The parts of an area where a neighbour is not low enough."""
        for index in self.footprints.query(area, predicate="intersects").tolist():
            if index == house:
                continue
            part = area.intersection(self.shapes[index])
            known = []
            for shape, plane in self.roofs[index]:
                if not (under := part.intersection(shape)).is_empty:
                    known.append(shape)
                    yield above(under, plane, underside, CLEARANCE)
            # A place without a roof face is at most as high as the whole house.
            house_top = self.buildings[index].base + self.buildings[index].height
            top = Plane(np.array([*part.centroid.coords[0], house_top]), UP)
            yield above(part.difference(union_all(known)), top, underside, CLEARANCE)

    def taken(self, house: int, area: Polygon, underside: Plane) -> Iterator[BaseGeometry]:
        """The parts of an area where the board of another overhang would meet this one."""
        near = self.footprints.query(area, predicate="dwithin", distance=MITER_LIMIT * OVERHANG)
        for index in near.tolist():
            for shape, plane in self.laid[index] if index != house else ():
                if not (under := area.intersection(shape)).is_empty:
                    higher = above(under, plane, underside, -2 * FASCIA)
                    yield above(under, plane, underside, 0).difference(higher)

    def open_spans(self, a: Vec, b: Vec, outward: Vec, normal: Vec, house: int) -> list[Span]:
        """The parts of a roof edge on the outline where an overhang meets no other house."""
        shape = self.shapes[house]
        probe = beside(a, b, outward, shape.boundary)
        if probe is None or shape.intersects(probe):
            return []
        if abs(normal[2]) < UPRIGHT:
            # An upright face has no height over a place: any footprint beside it closes the edge.
            return [(0, 1)] if exposed(a, b, outward, shape.boundary, self.footprints) else []
        a2, b2 = a + outward * OVERHANG, b + outward * OVERHANG
        roof = Polygon([p[:2] for p in (a, b, b2, a2)])
        under = Plane(a - UP * FASCIA, normal)
        # Beside the outer edge is the gutter: there the height of that edge counts.
        out = np.array([*flat_direction(outward), 0.0])
        far = [p[:2] + out[:2] * (REACH + 2 * SLIVER) for p in (b, a)]
        level = Plane(a2 - UP * FASCIA, np.cross(b - a, out))
        areas = [
            *self.blocked(house, roof, under),
            *self.blocked(house, Polygon([a2[:2], b2[:2], *far]), level),
            *self.taken(house, roof, under),
        ]
        length = math.dist(a[:2], b[:2])
        along = (b[:2] - a[:2]) / length
        closed: list[Span] = []
        for part in chain.from_iterable(map(solid_parts, areas)):
            reach = (np.asarray(part.exterior.coords) - a[:2]) @ along
            closed.append((float(reach.min() - SLIVER), float(reach.max() + SLIVER)))
        if not closed:
            return [(0, 1)]
        spans, start = [], 0.0
        for low, high in [*sorted(closed), (length, length)]:
            if low - start > SHORTEST:
                spans.append((start / length, min(low / length, 1)))
            start = max(start, high)
        return spans

    def crowded(self, corner: Sequence[Vec], normal: Vec, house: int) -> bool:
        """Whether another house stands in the mitred corner of an overhang."""
        if abs(normal[2]) < UPRIGHT:
            return False
        area = Polygon([p[:2] for p in corner])
        if not area.is_valid or area.area < SLIVER**2:
            return False
        under = Plane(corner[0] - UP * FASCIA, normal)
        areas = [*self.blocked(house, area, under), *self.taken(house, area, under)]
        return any(True for part in areas for _ in solid_parts(part))

    def ring_strips(self, ring: Ring, normal: Vec, house: int) -> list[Strip]:
        """The overhangs of a roof ring: mitred at the corners, square where they are cut.

        A tiny edge belongs to its corner: the long edges on both sides of it meet in one tip, and
        a triangle closes the wedge. With an overhang of its own it would throw a long point.
        Two edges that run back beside each other have no common tip: both overhangs end square.
        """
        points = np.asarray(ring, dtype="float64")
        count = len(points)
        directions, outward = ring_frame(points, normal)
        after = np.roll(points, -1, axis=0)
        axes = 3 if abs(normal[2]) < UPRIGHT else 2
        long = np.linalg.norm((after - points)[:, :axes], axis=1) >= TOLERANCE
        if not long.any():
            return []
        spans = [
            self.open_spans(points[i], after[i], outward[i], normal, house) if long[i] else []
            for i in range(count)
        ]
        first = [OVERHANG if part and part[0][0] == 0 else 0 for part in spans]
        last = [OVERHANG if part and part[-1][1] == 1 else 0 for part in spans]
        tips: list[Vec | None] = []
        for k in range(count):
            i = next(j % count for j in range(k - 1, k - 1 - count, -1) if long[j % count])
            j = next(j % count for j in range(k, k + count) if long[j % count])
            here = after[i] if last[i] else points[j]
            before = directions[i], outward[i], last[i]
            tip = miter(here, *before, directions[j], outward[j], first[j])
            corner = (here, here + outward[i] * last[i], tip, here + outward[j] * first[j])
            back = directions[i] @ directions[j] < BACK
            tips.append(None if back or self.crowded(corner, normal, house) else tip)
            wedge = (points[k], after[k], tip)
            if not long[k] and (last[i] or first[j]) and not self.crowded(wedge, normal, house):
                spans[k] = [(0, 1)] if tips[k] is not None else []
        strips = []
        for i, out in enumerate(outward):
            for start, end in spans[i]:
                a, b = (points[i] + t * (after[i] - points[i]) for t in (start, end))
                a2 = tips[i] if start == 0 else None
                b2 = tips[(i + 1) % count] if end == 1 else None
                outer = (
                    a + out * OVERHANG if a2 is None else a2,
                    b + out * OVERHANG if b2 is None else b2,
                )
                cuts = (start > 0) + (end < 1)
                strips.append(Strip(i, (a, b), outer, out, (a2 is None, b2 is None), cuts))
        return strips


def overhang(vertices: Vec, faces: list[Face], rings: Rings, strips: Iterable[Strip]) -> Indexed:
    """Roof faces plus eave and verge strips, fascia and soffit at open edges of a pitched roof."""
    mesh = Indexed(vertices)
    mesh.faces.extend(faces)
    normal = plane_normal(rings[0])
    top = normal if normal[2] >= 0 else -normal
    drop = UP * FASCIA
    for _, (a, b), (a2, b2), outward, capped, _ in strips:
        mesh.polygon((a, b, b2, a2), want=top)
        mesh.polygon((a2, b2, b2 - drop, a2 - drop), want=outward)
        mesh.polygon((a - drop, b - drop, b2 - drop, a2 - drop), want=-UP)
        for p, p2, cap, away in ((a, a2, capped[0], a - b), (b, b2, capped[1], b - a)):
            if cap:
                mesh.polygon((p, p2, p2 - drop, p - drop), want=away)
    return mesh


def parapet_trims(
    rings: Rings, base: float, boundary: BaseGeometry, footprints: STRtree
) -> list[Trim] | None:
    """The trimmed rings of a flat roof that gets a parapet, or None.

    It needs an open edge and more wall below the roof than the parapet replaces.
    """
    if min(z for ring in rings for _, _, z in ring) - base <= PARAPET_HEIGHT:
        return None
    normal = plane_normal(rings[0])
    trims = [trim_ring(ring, normal, -PARAPET_WIDTH, boundary, footprints) for ring in rings]
    return trims if any(edges for *_, edges in trims) else None


def ring_edges(points: Vec) -> list[Edge]:
    """Direction-free keys of a ring's edges, so two faces that share an edge match."""
    corners = [tuple(np.round(point, 3).tolist()) for point in points]
    return [frozenset(pair) for pair in zip(corners, corners[1:] + corners[:1], strict=True)]


def parapet(trims: Iterable[Trim], shared: Container[Edge]) -> Indexed:
    """The top PARAPET_HEIGHT of wall round a lowered flat roof; u runs along each ring.

    The roof face drops by PARAPET_HEIGHT. Open edges get a cap at the old roof height. Every
    edge that no other lowered face shares gets an inner face from the dropped roof up to the
    cap, so no gap opens at a shared wall, a step or a pitched roof.
    """
    mesh = Indexed()
    drop = UP * PARAPET_HEIGHT
    for points, outward, moved, edges in trims:
        steps = np.linalg.norm(np.diff(points[:, :2], axis=0, append=points[:1, :2]), axis=1)
        along = np.concatenate(([0], np.cumsum(steps)))
        for i, edge in enumerate(ring_edges(points)):
            j = (i + 1) % len(points)
            a, b, a2, b2, out = points[i], points[j], moved[i], moved[j], outward[i]
            keys = [(along[i],), (along[i + 1],), (along[i + 1],), (along[i],)]
            if (i, j) in edges:
                mesh.polygon((a, b, b2, a2), keys, UP)
            if edge not in shared:
                mesh.polygon((a2 - drop, b2 - drop, b2, a2), keys, -out)
    return mesh


def convex(ring: Ring | Vec, normal: Vec) -> bool:
    points = np.asarray(ring, dtype="float64")
    edges = np.roll(points, -1, axis=0) - points
    turns = np.cross(edges, np.roll(edges, -1, axis=0)) @ normal
    return bool(np.all(turns > 1e-9))


def clip(polygon: Sequence[Vec], level: float, keep_above: bool) -> list[Vec]:
    """Clip a convex polygon at a horizontal plane."""
    result: list[Vec] = []
    for k, current in enumerate(polygon):
        previous = polygon[k - 1]
        inside = (current[2] >= level) == keep_above
        if ((previous[2] >= level) == keep_above) != inside:
            t = (level - previous[2]) / (current[2] - previous[2])
            result.append(previous + t * (current - previous))
        if inside:
            result.append(current)
    return result


def slices(polygon: Vec, levels: Iterable[float]) -> Iterator[list[Vec]]:
    """Cut a convex polygon at horizontal levels into convex pieces."""
    low, high = polygon[:, 2].min(), polygon[:, 2].max()
    cuts = [level for level in levels if low + 1e-6 < level < high - 1e-6]
    bounds = [-math.inf, *cuts, math.inf]
    for bottom, top in pairwise(bounds):
        piece = list(polygon)
        if bottom > -math.inf:
            piece = clip(piece, bottom, True)
        if top < math.inf:
            piece = clip(piece, top, False)
        yield piece


def facade_uv(points: Vec, normal: Vec, start: Vec, base: float) -> Vec:
    direction = np.array([-normal[1], normal[0]])
    direction /= max(math.hypot(*direction), 1e-12)
    return np.column_stack((points[:, :2] @ direction - start[:2] @ direction, points[:, 2] - base))


def wall_shading(
    vertices: Vec, faces: list[Face], rings: Rings, base: float, sheltered: bool
) -> tuple[Vec, list[Face], Vec, Vec]:
    """Cut a wall into height bands; return points, faces, facade UVs and occlusion."""
    ring = np.asarray(rings[0], dtype="float64")
    normal = plane_normal(ring)
    heights = ring[:, 2]
    tops = heights[heights > heights.min() + TOLERANCE]
    level_top = tops.size and np.ptp(tops) < TOLERANCE
    eave = float(tops.min() - base) if sheltered and level_top else None
    bands = [eave - EAVE_BAND] if eave is not None else []
    levels = sorted({base + cut for cut in (*GROUND_CUTS, *bands)})
    if len(rings) == 1 and convex(ring, normal):
        pieces = [ring]
    else:
        pieces = [vertices[list(face)] for face in faces]
    mesh = Indexed()
    for piece in pieces:
        for part in slices(piece, levels):
            mesh.polygon(part)
    points = mesh.array()
    # u starts at the wall corner that comes first from the left when seen from outside.
    direction = np.array([-normal[1], normal[0]])
    start = ring[np.argmin(ring[:, :2] @ direction)]
    uv = facade_uv(points, normal, start, base)
    return points, mesh.faces, uv, eave_ambient(uv[:, 1], eave)


def plinth(footprint: BaseGeometry, base: float, footprints: STRtree) -> Indexed:
    """A proud, darker band along the open edges of the footprint, mitred at the corners."""
    mesh = Indexed()
    boundary = footprint.boundary
    top, bottom = UP * PLINTH_HEIGHT, UP * -PLINTH_DEPTH
    for polygon in polygon_parts(orient_polygons(footprint)):
        for ring in [polygon.exterior, *polygon.interiors]:
            ground = [(x, y, base) for x, y in ring.coords[:-1]]
            points, outward, moved, edges = trim_ring(
                ground, UP, PLINTH_PROUD, boundary, footprints
            )
            for i, j in edges:
                a, b, a2, b2 = points[i], points[j], moved[i], moved[j]
                mesh.polygon((a2 + bottom, b2 + bottom, b2 + top, a2 + top), want=outward[i])
                mesh.polygon((a + top, b + top, b2 + top, a2 + top), want=UP)
    return mesh


def decorate(
    house: int,
    plan: RoofPlan,
    photo: Orthophoto,
    identity: int,
    walls: Mesh,
    roofs: Mesh,
    plinths: Mesh,
) -> tuple[int, int]:
    """Add one building's walls, roofs, trim and plinths; return its eave (cm) and storeys.

    `house` is the place of the building in `plan`.
    """
    building = plan.buildings[house]
    wall_faces, roof_faces = plan.shells[house]
    strips = plan.strips[house]
    footprints = plan.footprints
    boundary = building.footprint.boundary
    eave = eave_height(building, [rings for _, rings in roof_faces])
    floors = storey_count(eave, building.height)

    def add_wall(points: Vec, faces: list[Face], uv: Vec, ao: Vec, wall: int = -1) -> None:
        count = len(points)
        walls.add(
            points,
            faces,
            TEXCOORD_0=uv,
            COLOR_0=grey(ao),
            _BUILDING=[identity] * count,
            _WALL=[wall] * count,
        )

    def add_roof(points: Vec, faces: list[Face], color: Rgba) -> None:
        count = len(points)
        roofs.add(points, faces, COLOR_0=[color] * count, _BUILDING=[identity] * count)

    # Flat faces, each with its parapet trims or None; edges two lowered faces share stay open.
    flat: dict[int, list[Trim] | None] = {}
    for k, (_, rings) in enumerate(roof_faces):
        if abs(plane_normal(rings[0])[2]) >= FLAT:
            flat[k] = parapet_trims(rings, building.base, boundary, footprints)
    counts = Counter(
        edge for trims in flat.values() if trims for t in trims for edge in ring_edges(t[0])
    )
    shared = {edge for edge, count in counts.items() if count > 1}
    sheltered = False
    polygons = [horizontal_polygon(rings) for _, rings in roof_faces]
    samples = [photo.roof_color(polygon) for polygon in polygons]
    shared_color = building_roof_color(samples, [polygon.area for polygon in polygons])
    for k, ((vertices, faces), rings) in enumerate(roof_faces):
        color = tuple(sample) if (sample := samples[k]) is not None else shared_color
        if k in flat:
            trims = flat[k]
            drop = UP * PARAPET_HEIGHT if trims else 0
            add_roof(vertices - drop, faces, color)
            if trims:
                mesh = parapet(trims, shared)
                points = mesh.array()
                v = points[:, 2] - building.base
                uv = np.column_stack(([key[0] for key in mesh.keys], v))
                add_wall(points, mesh.faces, uv, np.ones_like(v))
        else:
            mesh = overhang(vertices, faces, rings, chain.from_iterable(strips[k]))
            sheltered |= len(mesh.faces) > len(faces)
            add_roof(mesh.array(), mesh.faces, color)
    trim = dress_roofs(building, roof_faces, polygons, identity, strips)
    if trim.faces:
        roofs.add(
            trim.array(),
            trim.faces,
            COLOR_0=[key[0] for key in trim.keys],
            _BUILDING=[identity] * len(trim.points),
        )
    for index, ((vertices, faces), rings) in enumerate(wall_faces):
        add_wall(*wall_shading(vertices, faces, rings, building.base, sheltered), wall=index)
    mesh = plinth(building.footprint, building.base, footprints)
    if mesh.faces:
        points = mesh.array()
        v = np.maximum(points[:, 2] - building.base, 0)
        ao = (1 - GROUND_AO * np.exp(-v / GROUND_FALLOFF)) * PLINTH_SHADE
        plinths.add(points, mesh.faces, COLOR_0=grey(ao))
    return round(eave * 100), floors


def roof_opening(eave: float, pitch: float, area: float) -> str | None:
    if eave > 8 and pitch > 35:
        return "dormer"
    if area > 60:
        return "window"
    return None


def wants_chimney(key: int, residential: bool, pitch: float) -> bool:
    return residential and pitch > 5 and key % 5 < 4


def roof_panel(
    rings: Rings,
    polygon: BaseGeometry,
    normal: Vec,
    width: float,
    depth: float,
    uphill_fraction: float,
) -> list[Vec] | None:
    """Level across the slope, with all four corners inside the source face."""
    uphill = -normal[:2] / np.linalg.norm(normal[:2])
    across = np.array([uphill[1], -uphill[0]])
    reference = np.asarray(rings[0][0])
    centre = np.array(polygon.centroid.coords[0])
    run = (np.asarray(rings[0])[:, :2] - centre) @ uphill
    centre += uphill * run.max() * uphill_fraction
    xy = [
        centre + side * across * width / 2 + end * uphill * depth / 2
        for side, end in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    ]
    if not polygon.covers(Polygon(xy)):
        return None
    return [np.array([*p, reference[2] - (p - reference[:2]) @ normal[:2] / normal[2]]) for p in xy]


def add_roof_opening(mesh: Indexed, panel: Sequence[Vec], opening: str) -> None:
    a, b, c, d = (p + UP * 0.075 for p in panel)
    if opening == "window":
        mesh.polygon((a, b, c, d), [(LEAD,)] * 4, UP)
        glass = [p * 0.83 + (a + b + c + d) / 4 * 0.17 + UP * 0.015 for p in (a, b, c, d)]
        mesh.polygon(glass, [(GLASS,)] * 4, UP)
        return
    e, f = a + UP * 1.15, b + UP * 1.15
    # Shed dormer. Its roof falls toward the eave, and the cheek walls meet the tile plane.
    front = np.cross(b - a, UP)
    for points, normal in [((a, b, f, e), front), ((a, e, d), a - b), ((b, c, f), b - a)]:
        mesh.polygon(points, [(DORMER,)] * len(points), normal)
    trim = (b - a) * 0.11
    mesh.polygon((e - trim, f + trim, c + trim, d - trim), [(LEAD,)] * 4, UP)
    span = (b - a) * 0.19
    proud = front / np.linalg.norm(front) * 0.015
    for inset, low, high, colour in [(0.8, 0.16, 0.91, LEAD), (1, 0.23, 0.84, GLASS)]:
        left, right = a + span * inset + proud, b - span * inset + proud
        proud *= 2
        mesh.polygon(
            (left + UP * low, right + UP * low, right + UP * high, left + UP * high),
            [(colour,)] * 4,
            front,
        )


def add_chimney(mesh: Indexed, panel: Sequence[Vec]) -> None:
    top_z = max(point[2] for point in panel) + 0.85
    top = [np.array([*point[:2], top_z]) for point in panel]
    for i, j in zip(range(4), (1, 2, 3, 0), strict=True):
        a, b = panel[i], panel[j]
        mesh.polygon((a, b, top[j], top[i]), [(MASONRY,)] * 4, np.cross(b - a, UP))
    centre = sum(top) / 4
    cap = [centre + (p - centre) * 1.15 + UP * 0.055 for p in top]
    mesh.polygon(cap, [(LEAD,)] * 4, UP)


def dress_roofs(
    building: Building,
    roof_faces: Sequence[Triangulated],
    polygons: Sequence[Polygon],
    identity: int,
    strips: Mapping[int, Sequence[Sequence[Strip]]],
) -> Indexed:
    """Build trim in one indexed batch, using the original LoD2 roof planes as supports.

    `strips` holds the overhangs of each pitched roof face, ring by ring. A gutter hangs on them.
    """
    mesh = Indexed()
    pitched: list[tuple[float, float, Polygon, Rings, Vec]] = []
    ridge_edges: dict[Edge, Vec] = {}
    for k, ((_, rings), polygon) in enumerate(zip(roof_faces, polygons, strict=True)):
        normal = plane_normal(rings[0])
        normal *= 1 if normal[2] >= 0 else -1
        pitch = math.degrees(math.acos(min(1.0, normal[2])))
        if pitch <= 5:
            continue
        points = np.asarray(rings[0], dtype="float64")
        eaves: list[float] = []
        for strip in strips[k][0]:
            a, b = points[strip.edge], points[(strip.edge + 1) % len(points)]
            if abs(a[2] - b[2]) > 0.06 or strip.outward[2] > 0:
                continue
            eaves.append(float(np.linalg.norm(b - a)))
            offset = strip.outward * 0.07
            a, b = (corner + offset for corner in strip.outer)
            mid = UP * 0.08
            mesh.polygon((a, b, b - mid, a - mid), [(ZINC,)] * 4, strip.outward)
            mesh.polygon((a - mid, b - mid, b - offset, a - offset), [(LEAD,)] * 4, UP)
        for i, edge in enumerate(ring_edges(points)):
            a, b = points[i], points[(i + 1) % len(points)]
            if abs(a[2] - b[2]) > 0.06 or np.linalg.norm(a - b) < 0.5:
                continue
            if (previous := ridge_edges.get(edge)) is None:
                ridge_edges[edge] = normal
            elif previous[:2] @ normal[:2] < -0.02 and a[2] >= points[:, 2].max() - 0.06:
                across = np.cross(b - a, UP)
                across *= 0.15 / np.linalg.norm(across)
                crest = UP * 0.115
                lip = UP * 0.035
                mesh.polygon(
                    (a + crest, b + crest, b + across + lip, a + across + lip), [(RIDGE,)] * 4, UP
                )
                mesh.polygon(
                    (a + crest, b + crest, b - across + lip, a - across + lip), [(RIDGE,)] * 4, UP
                )
        pitched.append((max(eaves, default=0), pitch, polygon, rings, normal))
    if not pitched:
        return mesh
    pitched.sort(key=lambda face: face[2].area, reverse=True)
    area = sum(face[2].area for face in pitched)
    # A dormer takes priority over a roof window elsewhere on the same roof.
    for desired in ("dormer", "window"):
        for eave, pitch, polygon, rings, normal in pitched:
            if roof_opening(eave, pitch, area) != desired:
                continue
            size = (1.55, 1.25) if desired == "dormer" else (0.9, 1.12)
            panel = roof_panel(rings, polygon, normal, *size, -0.24)
            if panel is not None:
                add_roof_opening(mesh, panel, desired)
                break
        else:
            continue
        break
    residential = building.function == "31001_1000" or (
        not building.function and building.height >= 4
    )
    for _, pitch, polygon, rings, normal in pitched:
        if wants_chimney(identity, residential, pitch):
            panel = roof_panel(rings, polygon, normal, 0.7, 0.55, 0.64)
            if panel is not None:
                add_chimney(mesh, panel)
                break
    return mesh
