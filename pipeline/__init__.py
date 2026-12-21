# SPDX-License-Identifier: GPL-3.0-or-later
"""Build the Turnerschule world from local geodata."""

import math

from shapely import union_all
from shapely.geometry import Point
from shapely.geometry.base import BaseGeometry

E = 700606
N = 5332274
CRS = "EPSG:25832"
RADIUS = 1000
EXTENT = 1100
STEP = 2
START_CIRCLE = (0, 0, RADIUS)
CIRCLES: tuple[tuple[int, int, int], ...] = (START_CIRCLE, (699150 - E, N - 5331800, RADIUS))


def legacy_area() -> bool:
    """Keep the original file format and clipping rules for the start circle alone."""
    return CIRCLES == (START_CIRCLE,)


def circles(radius: float | None = None) -> tuple[tuple[int, int, float], ...]:
    return CIRCLES if radius is None else ((0, 0, radius),)


def inside_area(x: float, z: float, radius: float | None = None) -> bool:
    return any(math.hypot(x - cx, z - cz) <= r for cx, cz, r in circles(radius))


def area_shape(
    radius: float | None = None, *, margin: float = 0, quad_segs: int = 64
) -> BaseGeometry:
    disks = [Point(x, z).buffer(r + margin, quad_segs=quad_segs) for x, z, r in circles(radius)]
    return disks[0] if len(disks) == 1 else union_all(disks)


def area_bounds(*, margin: int = EXTENT - RADIUS) -> tuple[int, int, int, int]:
    """Local bounds in west, north, east, south order, snapped outward to the grid."""
    return (
        STEP * math.floor((min(x - r for x, _, r in CIRCLES) - margin) / STEP),
        STEP * math.floor((min(z - r for _, z, r in CIRCLES) - margin) / STEP),
        STEP * math.ceil((max(x + r for x, _, r in CIRCLES) + margin) / STEP),
        STEP * math.ceil((max(z + r for _, z, r in CIRCLES) + margin) / STEP),
    )


def projected_bounds(*, margin: int = EXTENT - RADIUS) -> tuple[int, int, int, int]:
    """EPSG:25832 bounds in west, south, east, north order."""
    x_min, z_min, x_max, z_max = area_bounds(margin=margin)
    return E + x_min, N - z_max, E + x_max, N - z_min
