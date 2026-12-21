# SPDX-License-Identifier: GPL-3.0-or-later
import math
import struct
import xml.etree.ElementTree as ET
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path
from typing import cast

import numpy as np
from numpy.typing import NDArray
from shapely import constrained_delaunay_triangles, make_valid, orient_polygons, union_all
from shapely.errors import GEOSException
from shapely.geometry import GeometryCollection, MultiPoint, Polygon
from shapely.geometry.base import BaseGeometry

from . import E, N, inside_area

GML = "{http://www.opengis.net/gml}"
BLDG = "{http://www.opengis.net/citygml/building/1.0}"
HEIGHT_TOLERANCE = 0.1
# A LoD2 surface polygon: its exterior ring, then its holes, as (easting, northing, height).
Point3 = tuple[float, float, float]
Ring = list[Point3]
Rings = list[Ring]
Face = tuple[int, int, int]
# A triangulated surface: (vertices, faces) and the rings it came from.
Triangulated = tuple[tuple[NDArray[np.float64], list[Face]], Rings]
Shell = tuple[list[Triangulated], list[Triangulated]]


def ring_coords(ring: ET.Element) -> Ring:
    values = ring.findtext(f"{GML}posList")
    if values is None:
        # Every gml:pos of a LoD2 tile holds its coordinates as text.
        values = " ".join(pos.text for pos in ring.findall(f"{GML}pos"))  # type: ignore[misc]
    coordinates = list(zip(*[iter(map(float, values.split()))] * 3, strict=True))
    return list(dict.fromkeys(coordinates))


def surface_polygons(feature: ET.Element, kind: str) -> Iterator[Rings]:
    for surface in feature.iter(f"{BLDG}{kind}Surface"):
        for polygon in surface.iter(f"{GML}Polygon"):
            yield [
                # Every gml:exterior and gml:interior holds one gml:LinearRing.
                ring_coords(boundary.find(f"{GML}LinearRing"))  # type: ignore[arg-type]
                for boundary in polygon
                if boundary.tag in (f"{GML}exterior", f"{GML}interior")
            ]


def polygon_parts(shape: BaseGeometry) -> Iterator[Polygon]:
    if isinstance(shape, Polygon):
        if not shape.is_empty:
            yield shape
    elif hasattr(shape, "geoms"):
        for part in shape.geoms:
            yield from polygon_parts(part)


def horizontal_polygon(rings: Rings) -> Polygon:
    shell, *holes = [[(e, n) for e, n, _ in ring] for ring in rings]
    return Polygon(shell, holes)


@dataclass
class Building:
    identifier: str
    footprint: BaseGeometry
    base: float
    height: float
    walls: list[Rings]
    roofs: list[Rings]
    function: str = ""


def read_building(feature: ET.Element) -> Building | None:
    ground = list(surface_polygons(feature, "Ground"))
    if ground:
        parts = [
            part
            for rings in ground
            for part in polygon_parts(make_valid(horizontal_polygon(rings)))
        ]
        footprint = union_all(parts)
    else:
        footprint = Polygon()
    walls = list(surface_polygons(feature, "Wall"))
    roofs = list(surface_polygons(feature, "Roof"))
    if footprint.is_empty:
        # Some objects have no usable GroundSurface. Recover the plan from their shell.
        points = [point for rings in [*walls, *roofs] for ring in rings for point in ring]
        footprint = MultiPoint([(e, n) for e, n, _ in points]).convex_hull
        if footprint.geom_type != "Polygon":
            raise ValueError(f"Building {feature.get(f'{GML}id')} has no polygonal footprint")
        ground = [[points]]
    centre = footprint.centroid
    if not inside_area(centre.x - E, N - centre.y):
        return None
    base = min(h for rings in ground for ring in rings for _, _, h in ring)
    measured: str | float | None = feature.findtext(f"{BLDG}measuredHeight")
    if measured is None:
        measured = max(h for rings in roofs for ring in rings for _, _, h in ring) - base
    return Building(
        # Every LoD2 building carries a gml:id.
        feature.get(f"{GML}id"),  # type: ignore[arg-type]
        footprint,
        base,
        float(measured),
        walls,
        roofs,
        feature.findtext(f"{BLDG}function", ""),
    )


def read_buildings(
    folder: Path, *, tile_dates: list[str | None] | None = None
) -> Iterator[Building]:
    paths = sorted(folder.glob("*.gml"))
    if not paths:
        raise ValueError(f"No CityGML tiles in {folder}")
    seen = set()
    for path in paths:
        with path.open("rb") as stream:
            # The tiles are the LoD2 open data that the pipeline downloads itself.
            events = ET.iterparse(stream, events=("start", "end"))  # noqa: S314
            _, root = next(events)
            for event, member in events:
                if event == "end" and member.tag.rsplit("}", 1)[-1] == "cityObjectMember":
                    feature = member.find(f"{BLDG}Building")
                    if feature is not None:
                        building = read_building(feature)
                        if building is not None and building.identifier not in seen:
                            seen.add(building.identifier)
                            yield building
                    root.remove(member)
        if tile_dates is not None:
            tile_dates.append(root.findtext("{*}creationDate"))


def triangles(rings: Rings, roof: bool) -> tuple[NDArray[np.float64], list[Face]]:
    # Project onto the plane that retains the most area, including vertical walls.
    vertices = np.asarray([point for ring in rings for point in ring], dtype="float64")
    shell = vertices[: len(rings[0])]
    if len(shell) < 3:
        raise ValueError("Polygon has fewer than three vertices")
    shifted = shell - shell[0]
    normal = np.cross(shifted, np.roll(shifted, -1, axis=0)).sum(axis=0)
    axis = int(np.argmax(np.abs(normal)))
    if abs(normal[axis]) < 1e-8:
        raise ValueError("Polygon has no area")

    axes = [(axis + 1) % 3, (axis + 2) % 3]
    projected = vertices[:, axes] - vertices[0, axes]
    bounds = np.cumsum([len(ring) for ring in rings[:-1]])
    exterior, *holes = np.split(projected, bounds)
    projected_polygon = Polygon(exterior, holes)
    if not projected_polygon.is_valid:
        raise ValueError("Invalid projected polygon")

    # Convex polygons can be split into a fan. Keep CDT for concave and holed rings.
    vectors = np.roll(exterior, -1, axis=0) - exterior
    next_vectors = np.roll(vectors, -1, axis=0)
    turns = vectors[:, 0] * next_vectors[:, 1] - vectors[:, 1] * next_vectors[:, 0]
    sign = np.sign(normal[axis])
    if not holes and np.all(sign * turns > 1e-10):
        faces = [(0, i, i + 1) for i in range(1, len(exterior) - 1)]
    else:
        lookup = {tuple(point): index for index, point in enumerate(projected)}
        faces = []
        # The triangulation holds only triangles.
        triangulation = cast(
            "GeometryCollection[Polygon]", constrained_delaunay_triangles(projected_polygon)
        )
        for face in triangulation.geoms:
            a, b, c = (lookup[point] for point in list(face.exterior.coords)[:3])
            faces.append((a, b, c) if face.exterior.is_ccw == (sign > 0) else (a, c, b))
        if not faces:
            raise ValueError("Triangulation returned no faces")
    if roof and normal[2] < 0:
        faces = [(a, c, b) for a, b, c in faces]
    return vertices, faces


def extrude(building: Building) -> tuple[list[Rings], list[Rings]]:
    walls: list[Rings] = []
    roofs: list[Rings] = []
    bottom, top = building.base, building.base + building.height
    for polygon in polygon_parts(orient_polygons(building.footprint)):
        roof: Rings = []
        for ring in [polygon.exterior, *polygon.interiors]:
            points = list(ring.coords)
            roof.append([(e, n, top) for e, n in points[:-1]])
            for (e, n), (f, m) in pairwise(points):
                walls.append([[(e, n, bottom), (f, m, bottom), (f, m, top), (e, n, top)]])
        roofs.append(roof)
    return walls, roofs


def mesh_surfaces(building: Building) -> tuple[Shell, bool]:
    try:
        if not building.walls or not building.roofs:
            raise ValueError("Incomplete building shell")
        shell = triangulate_shell(building.walls, building.roofs)
    except ValueError, GEOSException:
        walls, roofs = extrude(building)
        return triangulate_shell(walls, roofs), True

    elevations = [points[:, 2] for group in shell for (points, _), _ in group]
    bottom = min(z.min() for z in elevations)
    top = max(z.max() for z in elevations)
    correction = building.height - (top - bottom)
    if abs(correction) <= HEIGHT_TOLERANCE:
        return shell, False

    eave = min(points[:, 2].min() for (points, _), _ in shell[1])
    rise = eave - bottom
    if not math.isfinite(correction) or rise <= 0 or rise + correction <= 0:
        raise ValueError(f"Building {building.identifier}: roof cannot fit measuredHeight")

    # Translate the roof intact. Taper the shift to zero at the bottom of the walls.
    def adjusted(group: list[Rings]) -> list[Rings]:
        return [
            [
                [(x, y, z + correction * min(1.0, (z - bottom) / rise)) for x, y, z in ring]
                for ring in rings
            ]
            for rings in group
        ]

    try:
        return triangulate_shell(adjusted(building.walls), adjusted(building.roofs)), False
    except (ValueError, GEOSException) as error:
        raise ValueError(
            f"Building {building.identifier}: cannot reconcile measuredHeight"
        ) from error


def triangulate_shell(walls: Iterable[Rings], roofs: Iterable[Rings]) -> Shell:
    return (
        [(triangles(rings, False), rings) for rings in walls],
        [(triangles(rings, True), rings) for rings in roofs],
    )


def collision(buildings: Iterable[Building]) -> bytes:
    rings = []
    for building in buildings:
        # Reflecting northing flips winding. Store CCW outer rings and CW holes in (x,z).
        for polygon in polygon_parts(orient_polygons(building.footprint, exterior_cw=True)):
            for ring in [polygon.exterior, *polygon.interiors]:
                points = [(e - E, N - n) for e, n in list(ring.coords)[:-1]]
                rings.append(struct.pack("<H", len(points)))
                rings.append(np.asarray(points, dtype="<f4").tobytes())
    return struct.pack("<I", len(rings) // 2) + b"".join(rings)
