# SPDX-License-Identifier: GPL-3.0-or-later
"""Roof overhangs, parapets, plinths and wall shading data for buildings.glb."""

import math
from collections import Counter

import numpy as np
from shapely import orient_polygons
from shapely.geometry import Point

from .buildings import horizontal_polygon, polygon_parts
from .rasters import linear_rgba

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


def weighted_median(values, weights):
    """Return the lowest value that reaches half of the total weight."""
    order = np.argsort(values, kind="stable")
    reached = np.cumsum(np.asarray(weights, dtype="float64")[order]) * 2 >= np.sum(weights)
    return int(np.asarray(values)[order][np.argmax(reached)])


def building_roof_color(samples, areas):
    """Colour for roof faces without a DOP sample: the area-weighted median of the sampled faces."""
    sampled = [
        (sample, area) for sample, area in zip(samples, areas, strict=True) if sample is not None
    ]
    if not sampled:
        return ROOF_FALLBACK
    colours = np.array([list(sample[:3]) for sample, _ in sampled])
    weights = [area for _, area in sampled]
    return (*(weighted_median(colours[:, c], weights) for c in range(3)), 255)


def storey_count(eave, height):
    if height < 3.5:
        return 0
    return max(1, round((eave - 0.5) / 2.9))


def eave_height(building, roofs):
    # The largest roof face carries the main eave; dormers and annexes are smaller.
    largest = max(roofs, key=lambda rings: horizontal_polygon(rings).area)
    return min(h for _, _, h in largest[0]) - building.base


def area_vector(points):
    shifted = np.asarray(points, dtype="float64") - points[0]
    return np.cross(shifted, np.roll(shifted, -1, axis=0)).sum(axis=0)


def plane_normal(ring):
    normal = area_vector(np.asarray(ring, dtype="float64"))
    return normal / np.linalg.norm(normal)


def eave_ambient(v, eave):
    value = np.ones_like(v)
    if eave is not None:
        value *= 1 - EAVE_AO * np.clip((v - eave + EAVE_BAND) / EAVE_BAND, 0, 1)
    return value


def grey(values):
    return [(g, g, g, 255) for g in np.rint(np.asarray(values) * 255).astype(int).tolist()]


class Indexed:
    """Collects polygons and shares corners that have the same position and key."""

    def __init__(self, points=()):
        self.points, self.keys, self.faces, self.lookup = [], [], [], {}
        # Keep every given point so that existing face indices stay valid.
        for point in points:
            point = np.asarray(point, dtype="float64")
            self.lookup.setdefault(tuple(np.round(point, 4).tolist()), len(self.points))
            self.points.append(point)
            self.keys.append(())

    def index(self, point, key=()):
        point = np.asarray(point, dtype="float64")
        name = (*np.round(point, 4).tolist(), *key)
        if name not in self.lookup:
            self.lookup[name] = len(self.points)
            self.points.append(point)
            self.keys.append(key)
        return self.lookup[name]

    def polygon(self, points, keys=None, want=None):
        """Add a convex polygon as a fan; flip it when it does not face `want`."""
        keys = keys or [()] * len(points)
        corners = list(zip(points, keys, strict=True))
        # Reverse the corners rather than the triangles, so new corners are used in index order.
        if want is not None and area_vector(points) @ want < 0:
            corners = corners[:1] + corners[:0:-1]
        index = list(dict.fromkeys(self.index(p, k) for p, k in corners))
        # A convex piece repeats a corner only where a cut passes through it.
        self.faces.extend((index[0], index[k], index[k + 1]) for k in range(1, len(index) - 1))

    def array(self):
        return np.asarray(self.points, dtype="float64").reshape(-1, 3)


def miter(point, e1, o1, s1, e2, o2, s2):
    """Corner where the incoming edge, moved s1 along o1, meets the outgoing edge moved s2."""
    denominator = e1 @ o2
    if abs(denominator) < 1e-6:
        return point + o1 * (s1 if abs(s1) >= abs(s2) else s2)
    t = (s2 - s1 * (o1 @ o2)) / denominator
    corner = point + s1 * o1 + t * e1
    if np.linalg.norm(corner - point) > MITER_LIMIT * max(abs(s1), abs(s2)):
        return point + s1 * o1 + s2 * o2
    return corner


def exposed(a, b, outward, boundary, footprints):
    """True when the edge runs along the outline and no footprint lies just outside it."""
    across = outward[:2] / max(math.hypot(*outward[:2]), 1e-12)
    for point in (a, (a + b) / 2, b):
        if boundary.distance(Point(point[:2])) > TOLERANCE:
            return False
    probe = Point((a[:2] + b[:2]) / 2 + PROBE * across)
    return len(footprints.query(probe, predicate="intersects")) == 0


def trim_ring(ring, normal, shift, boundary, footprints):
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


def overhang(vertices, faces, rings, boundary, footprints):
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


def parapet_trims(rings, base, boundary, footprints):
    """The trimmed rings of a flat roof that gets a parapet, or None.

    It needs an open edge and more wall below the roof than the parapet replaces.
    """
    if min(z for ring in rings for _, _, z in ring) - base <= PARAPET_HEIGHT:
        return None
    normal = plane_normal(rings[0])
    trims = [trim_ring(ring, normal, -PARAPET_WIDTH, boundary, footprints) for ring in rings]
    return trims if any(edges for *_, edges in trims) else None


def ring_edges(points):
    """Direction-free keys of a ring's edges, so two faces that share an edge match."""
    corners = [tuple(np.round(point, 3).tolist()) for point in points]
    return [frozenset(pair) for pair in zip(corners, corners[1:] + corners[:1], strict=True)]


def parapet(trims, shared):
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


def convex(ring, normal):
    points = np.asarray(ring, dtype="float64")
    edges = np.roll(points, -1, axis=0) - points
    turns = np.cross(edges, np.roll(edges, -1, axis=0)) @ normal
    return bool(np.all(turns > 1e-9))


def clip(polygon, level, keep_above):
    """Clip a convex polygon at a horizontal plane."""
    result = []
    for k, current in enumerate(polygon):
        previous = polygon[k - 1]
        inside = (current[2] >= level) == keep_above
        if ((previous[2] >= level) == keep_above) != inside:
            t = (level - previous[2]) / (current[2] - previous[2])
            result.append(previous + t * (current - previous))
        if inside:
            result.append(current)
    return result


def slices(polygon, levels):
    """Cut a convex polygon at horizontal levels into convex pieces."""
    low, high = polygon[:, 2].min(), polygon[:, 2].max()
    cuts = [level for level in levels if low + 1e-6 < level < high - 1e-6]
    bounds = [-math.inf, *cuts, math.inf]
    for bottom, top in zip(bounds, bounds[1:], strict=False):
        piece = list(polygon)
        if bottom > -math.inf:
            piece = clip(piece, bottom, True)
        if top < math.inf:
            piece = clip(piece, top, False)
        yield piece


def facade_uv(points, normal, start, base):
    direction = np.array([-normal[1], normal[0]])
    direction /= max(math.hypot(*direction), 1e-12)
    return np.column_stack((points[:, :2] @ direction - start[:2] @ direction, points[:, 2] - base))


def wall_shading(vertices, faces, rings, base, sheltered):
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


def plinth(footprint, base, footprints):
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


def decorate(building, surfaces, photo, footprints, identity, walls, roofs, plinths):
    """Add one building's walls, roofs, trim and plinths; return its eave (cm) and storeys."""
    wall_faces, roof_faces = surfaces
    boundary = building.footprint.boundary
    eave = eave_height(building, [rings for _, rings in roof_faces])
    floors = storey_count(eave, building.height)

    def add_wall(points, faces, uv, ao):
        count = len(points)
        walls.add(
            points,
            faces,
            TEXCOORD_0=uv,
            COLOR_0=grey(ao),
            _BUILDING=[identity] * count,
        )

    def add_roof(points, faces, color):
        count = len(points)
        roofs.add(points, faces, COLOR_0=[color] * count, _BUILDING=[identity] * count)

    # Flat faces, each with its parapet trims or None; edges two lowered faces share stay open.
    flat = {}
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
        color = tuple(samples[k]) if samples[k] is not None else shared_color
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
    for (vertices, faces), rings in wall_faces:
        add_wall(*wall_shading(vertices, faces, rings, building.base, sheltered))
    mesh = plinth(building.footprint, building.base, footprints)
    if mesh.faces:
        points = mesh.array()
        v = np.maximum(points[:, 2] - building.base, 0)
        ao = (1 - GROUND_AO * np.exp(-v / GROUND_FALLOFF)) * PLINTH_SHADE
        plinths.add(points, mesh.faces, COLOR_0=grey(ao))
    return round(eave * 100), floors
