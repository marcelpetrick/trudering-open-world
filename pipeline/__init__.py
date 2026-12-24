# SPDX-License-Identifier: GPL-3.0-or-later
"""Build the Turnerschule world from local geodata."""

import math
from collections.abc import Callable, Iterable, Sequence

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
CIRCLES: tuple[tuple[int, int, int], ...] = (
    START_CIRCLE,
    (699150 - E, N - 5331800, RADIUS),  # Markgrafenschule (REQ-049)
    (698567 - E, N - 5332837, RADIUS),  # Feldbergschule (REQ-069)
)
# The first two circles. Circles after them must not move the rasters or the lists of the first
# two, so the ground patches and the photo tiles there stay the same.
HOME_COUNT = 2
# Width of a patch of the drawn ground (128 cells, src/look/world.ts) and of a photo tile.
PATCH_SIZE = 256
GROUND_TILE_SIZE = 512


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


def home_first[T](items: Iterable[T], places: Callable[[T], Iterable[Sequence[float]]]) -> list[T]:
    """Put what stands only in a later circle after the rest; both parts keep their order.

    The number of an object chooses its look and names it, so an old object keeps its number.
    An item without a place counts as an old one.
    """
    home = CIRCLES[:HOME_COUNT]
    if home == CIRCLES:
        return list(items)

    def later(item: T) -> bool:
        points = list(places(item))
        return bool(points) and all(
            math.hypot(x - cx, z - cz) > r for x, z in points for cx, cz, r in home
        )

    return sorted(items, key=later)


def grid_bounds(disks: tuple[tuple[int, int, int], ...], margin: int) -> tuple[int, int, int, int]:
    return (
        STEP * math.floor((min(x - r for x, _, r in disks) - margin) / STEP),
        STEP * math.floor((min(z - r for _, z, r in disks) - margin) / STEP),
        STEP * math.ceil((max(x + r for x, _, r in disks) + margin) / STEP),
        STEP * math.ceil((max(z + r for _, z, r in disks) + margin) / STEP),
    )


def home_bounds(*, margin: int = EXTENT - RADIUS) -> tuple[int, int, int, int]:
    """The bounds of the first two circles alone."""
    return grid_bounds(CIRCLES[:HOME_COUNT], margin)


def corner(margin: int, block: int) -> tuple[int, int]:
    """The north-west corner of the area, whole blocks away from that of the first circles."""
    west, north, _, _ = grid_bounds(CIRCLES, margin)
    home_west, home_north, _, _ = home_bounds(margin=margin)
    return (
        home_west - block * math.ceil((home_west - west) / block),
        home_north - block * math.ceil((home_north - north) / block),
    )


def area_bounds(*, margin: int = EXTENT - RADIUS) -> tuple[int, int, int, int]:
    """Local bounds in west, north, east, south order, snapped outward to the grid."""
    return *corner(margin, PATCH_SIZE), *grid_bounds(CIRCLES, margin)[2:]


def tile_origin() -> tuple[int, int]:
    """The local north-west corner of the first photo tile."""
    return corner(EXTENT - RADIUS, GROUND_TILE_SIZE)


def ground_used(x: float, z: float, size: float) -> bool:
    """Whether a square is drawn: the rectangle of the first circles and what lies near a later one.

    The rectangle around all circles has wide corners that no player gets near (REQ-069).
    """
    margin = EXTENT - RADIUS
    west, north, east, south = home_bounds()
    if x < east and x + size > west and z < south and z + size > north:
        return True
    return any(
        math.hypot(max(x - cx, 0, cx - x - size), max(z - cz, 0, cz - z - size)) < r + margin
        for cx, cz, r in CIRCLES[HOME_COUNT:]
    )


def projected_bounds(*, margin: int = EXTENT - RADIUS) -> tuple[int, int, int, int]:
    """EPSG:25832 bounds in west, south, east, north order."""
    x_min, z_min, x_max, z_max = area_bounds(margin=margin)
    return E + x_min, N - z_max, E + x_max, N - z_min
