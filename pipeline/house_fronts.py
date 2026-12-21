# SPDX-License-Identifier: GPL-3.0-or-later
"""Choose entrances on outdoor walls, in the coordinates used by the facade shader."""

import numpy as np
from shapely import STRtree
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon, box

from . import E, N
from .appearance import facade_style
from .details import facade_uv, plane_normal
from .osm import way_line
from .roadwidth import CLASS_WIDTHS, road_class


def door_wall(rings, footprint, base, footprints):
    ring = np.asarray(rings[0])
    low = ring[ring[:, 2] <= base + 0.1]
    if len(low) < 2:
        return None
    normal = plane_normal(ring)
    tangent = np.array([-normal[1], normal[0]])
    start = ring[np.argmin(ring[:, :2] @ tangent)]
    low = low[np.argsort(low[:, :2] @ tangent)]
    a, b = low[[0, -1], :2]
    segment = LineString([a, b])
    if segment.length < 1.2:
        return None
    middle = segment.interpolate(0.5, normalized=True)
    # Reject internal and shared walls. Both winding conventions are handled by testing both sides.
    probes = [Point(np.array(middle.coords[0]) + side * normal[:2] * 0.22) for side in (-1, 1)]
    if not any(footprint.covers(p) for p in probes) or all(
        len(footprints.query(p, predicate="intersects")) for p in probes
    ):
        return None
    surface = Polygon(
        facade_uv(ring, normal, start, base),
        [facade_uv(np.asarray(hole), normal, start, base) for hole in rings[1:]],
    )
    u0 = facade_uv(low[:1], normal, start, base)[0, 0]
    return segment, surface, u0


def street_front(walls, footprint, base, footprints, roads, entrances, garage):
    """Use a mapped entrance within 0.8 m or the closest eligible wall to a road."""
    candidates = []
    for index, rings in enumerate(walls):
        wall = door_wall(rings, footprint, base, footprints)
        if wall is None:
            continue
        segment, surface, u0 = wall
        entrance = min(entrances, key=segment.distance, default=None)
        mapped = entrance is not None and segment.distance(entrance) <= 0.8
        road = roads.nearest(segment)
        centre = segment.project(entrance) if mapped else segment.length / 2
        width = 2.5 if garage else 1.0
        height = 2.1
        half = width / 2 + 0.07
        if segment.length < 2 * half:
            continue
        along = min(max(centre, half), segment.length - half)
        u = round(u0 + along, 3)
        bottom = 0.04 if garage else 0.4
        if not surface.buffer(0.04).covers(box(u - half, bottom, u + half, bottom + height)):
            continue
        distance = segment.distance(roads.geometries[road]) if road is not None else 0.0
        candidates.append((not mapped, distance, index, u, width, height))
    best = min(candidates, default=None)
    return best[2:] if best else None


def facade_rows(buildings, keys, walls, shapes, osm, elements):
    footprints = STRtree([building.footprint for building in buildings])
    roads = STRtree(
        [
            affine_transform(way_line(item["geometry"]), [1, 0, 0, -1, E, N])
            for item in elements
            if len(item.get("geometry", ())) >= 2
            and road_class(item.get("tags", {}).get("highway", "")) in CLASS_WIDTHS
        ]
    )
    entrances = STRtree(
        [
            affine_transform(way_line([item, item]).centroid, [1, 0, 0, -1, E, N])
            for item in elements
            if item["type"] == "node" and item.get("tags", {}).get("entrance") in {"yes", "main"}
        ]
    )
    rows = {}
    for building in buildings:
        key = keys[building.identifier]
        tags = osm.get(key)
        material, colour, roof, garage, balcony = facade_style(
            key, building.function, building.height, tags
        )
        floors = (tags and tags[2]) or shapes[key][1]
        door = street_front(
            walls[key],
            building.footprint,
            building.base,
            footprints,
            roads,
            entrances.geometries[
                entrances.query(building.footprint, predicate="dwithin", distance=0.8)
            ],
            garage,
        )
        # Shutters use a second bit of the building seed. Keep them on house windows.
        shutters = residential_style(building, tags) and key % 3 == 0
        rows[key] = (material, colour, roof, floors, int(shutters) + 2 * int(balcony), garage, door)
    return dict(sorted(rows.items()))


def residential_style(building, tags):
    from .appearance import PROFILE_TYPES

    return building.function in {"31001_1000", "31001_3000"} or (
        tags is not None and tags[0] in PROFILE_TYPES["residential"]
    )
