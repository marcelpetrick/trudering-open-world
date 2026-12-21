# SPDX-License-Identifier: GPL-3.0-or-later
"""Roof overhangs, parapets, plinths and wall shading data for buildings.glb."""

import math
from collections import Counter
from collections.abc import Container, Iterable, Iterator, Sequence
from itertools import pairwise
from typing import TYPE_CHECKING

import numpy as np
from numpy.typing import ArrayLike, NDArray
from shapely import STRtree, orient_polygons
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

OVERHANG = 0.4
FASCIA = 0.12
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
    corner = point + s1 * o1 + t * e1
    if np.linalg.norm(corner - point) > MITER_LIMIT * max(abs(s1), abs(s2)):
        return point + s1 * o1 + s2 * o2
    return corner


def exposed(a: Vec, b: Vec, outward: Vec, boundary: BaseGeometry, footprints: STRtree) -> bool:
    """True when the edge runs along the outline and no footprint lies just outside it."""
    across = outward[:2] / max(math.hypot(*outward[:2]), 1e-12)
    for point in (a, (a + b) / 2, b):
        if boundary.distance(Point(point[:2])) > TOLERANCE:
            return False
    probe = Point((a[:2] + b[:2]) / 2 + PROBE * across)
    return len(footprints.query(probe, predicate="intersects")) == 0


def trim_ring(
    ring: Ring, normal: Vec, shift: float, boundary: BaseGeometry, footprints: STRtree
) -> Trim:
    """Edges of a ring that face open ground, and the ring moved `shift` out at those edges."""
    points = np.asarray(ring, dtype="float64")
    directions = np.roll(points, -1, axis=0) - points
    directions /= np.linalg.norm(directions, axis=1)[:, None]
    outward = np.cross(directions, normal)
    outward /= np.linalg.norm(outward, axis=1)[:, None]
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


def overhang(
    vertices: Vec, faces: list[Face], rings: Rings, boundary: BaseGeometry, footprints: STRtree
) -> Indexed:
    """Roof faces plus eave and verge strips, fascia and soffit at open edges of a pitched roof."""
    mesh = Indexed(vertices)
    mesh.faces.extend(faces)
    normal = plane_normal(rings[0])
    top = normal if normal[2] >= 0 else -normal
    drop = UP * FASCIA
    for ring in rings:
        points, outward, moved, edges = trim_ring(ring, normal, OVERHANG, boundary, footprints)
        for i, j in edges:
            a, b, a2, b2 = points[i], points[j], moved[i], moved[j]
            mesh.polygon((a, b, b2, a2), want=top)
            mesh.polygon((a2, b2, b2 - drop, a2 - drop), want=outward[i])
            mesh.polygon((a - drop, b - drop, b2 - drop, a2 - drop), want=-UP)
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
    building: Building,
    surfaces: Shell,
    photo: Orthophoto,
    footprints: STRtree,
    identity: int,
    walls: Mesh,
    roofs: Mesh,
    plinths: Mesh,
) -> tuple[int, int]:
    """Add one building's walls, roofs, trim and plinths; return its eave (cm) and storeys."""
    wall_faces, roof_faces = surfaces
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
            mesh = overhang(vertices, faces, rings, boundary, footprints)
            sheltered |= len(mesh.faces) > len(faces)
            add_roof(mesh.array(), mesh.faces, color)
    trim = dress_roofs(building, roof_faces, polygons, identity, boundary, footprints)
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
    boundary: BaseGeometry,
    footprints: STRtree,
) -> Indexed:
    """Build trim in one indexed batch, using the original LoD2 roof planes as supports."""
    mesh = Indexed()
    pitched: list[tuple[float, float, Polygon, Rings, Vec]] = []
    ridge_edges: dict[Edge, Vec] = {}
    for (_, rings), polygon in zip(roof_faces, polygons, strict=True):
        normal = plane_normal(rings[0])
        normal *= 1 if normal[2] >= 0 else -1
        pitch = math.degrees(math.acos(min(1.0, normal[2])))
        if pitch <= 5:
            continue
        points, outward, moved, exposed_edges = trim_ring(
            rings[0], plane_normal(rings[0]), OVERHANG, boundary, footprints
        )
        eaves: list[float] = []
        for i, j in exposed_edges:
            a, b = points[i], points[j]
            if abs(a[2] - b[2]) > 0.06 or outward[i][2] > 0:
                continue
            eaves.append(float(np.linalg.norm(b - a)))
            offset = outward[i] * 0.07
            a, b = moved[i] + offset, moved[j] + offset
            mid = UP * 0.08
            mesh.polygon((a, b, b - mid, a - mid), [(ZINC,)] * 4, outward[i])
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
