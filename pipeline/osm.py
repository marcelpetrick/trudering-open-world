# SPDX-License-Identifier: GPL-3.0-or-later
import json
import math
import unicodedata
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import TypedDict

from rasterio.warp import transform
from shapely import contains_xy, line_merge, make_valid, union_all
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import polygonize

from . import CRS, E, N, area_shape
from .appearance import tag_text
from .buildings import Building, polygon_parts
from .rasters import Terrain

STREET = "Turnerstraße"
FOREST_EDGE = 25
CAR_DISTANCE = 4
# Match the collision footprint in src/car/spec.ts.
CAR_HALF_LENGTH = 2.05
CAR_HALF_WIDTH = 0.9
CAR_RADIUS = math.hypot(CAR_HALF_LENGTH, CAR_HALF_WIDTH)
CLEARANCE = 0.01
# A car or player pose: x, z and heading.
Pose = tuple[float, float, float]


class LonLat(TypedDict, total=False):
    """A WGS 84 position of an Overpass way geometry or node."""

    lon: float
    lat: float


class OsmMember(TypedDict, total=False):
    type: str
    ref: int
    role: str
    geometry: list[LonLat]


class OsmElement(TypedDict, total=False):
    """One element of the Overpass JSON extract (node, way or relation)."""

    type: str
    id: int
    lon: float
    lat: float
    tags: dict[str, str]
    nodes: list[int]
    geometry: list[LonLat]
    members: list[OsmMember]


def way_line(geometry: Sequence[LonLat]) -> LineString:
    lons, lats = zip(*[(point["lon"], point["lat"]) for point in geometry], strict=True)
    # Without heights the transform returns only eastings and northings.
    easting, northing = transform("EPSG:4326", CRS, lons, lats)[:2]
    return LineString([(e - E, N - n) for e, n in zip(easting, northing, strict=True)])


def relation_polygon(element: OsmElement, ways: Mapping[int, list[LonLat]]) -> BaseGeometry:
    boundaries: dict[str, list[LineString]] = {"outer": [], "inner": []}
    for member in element["members"]:
        role = member["role"] or "outer"
        if member["type"] == "way" and role in boundaries:
            geometry = member.get("geometry") or ways.get(member["ref"])
            if geometry:
                boundaries[role].append(way_line(geometry))
    outer = union_all(list(polygonize(boundaries["outer"])))
    inner = union_all(list(polygonize(boundaries["inner"])))
    return outer.difference(inner)


@dataclass(frozen=True)
class BuildingFeature:
    identifier: tuple[str, int]
    footprint: BaseGeometry
    tags: dict[str, str]


def building_footprint(
    item: OsmElement, tags: Mapping[str, str], ways: Mapping[int, list[LonLat]]
) -> BaseGeometry:
    if item["type"] == "relation" and tags.get("type") == "multipolygon":
        return relation_polygon(item, ways)
    if (
        item["type"] == "way"
        and len(geometry := item.get("geometry", [])) >= 4
        and geometry[0] == geometry[-1]
    ):
        return union_all(list(polygon_parts(make_valid(Polygon(way_line(geometry))))))
    return Polygon()


def read_building_features(path: Path) -> list[BuildingFeature]:
    elements: list[OsmElement] = json.loads(path.read_text(encoding="utf-8"))["elements"]
    ways = {
        item["id"]: item["geometry"]
        for item in elements
        if item["type"] == "way" and "id" in item and item.get("geometry")
    }
    features: list[BuildingFeature] = []
    for item in elements:
        tags = item.get("tags", {})
        if "id" not in item or tag_text(tags.get("building", "")) in {None, "no"}:
            continue
        footprint = building_footprint(item, tags, ways)
        if not footprint.is_empty:
            features.append(BuildingFeature((item["type"], item["id"]), footprint, tags))
    return features


def read_osm(path: Path) -> tuple[BaseGeometry, BaseGeometry]:
    elements: list[OsmElement] = json.loads(path.read_text(encoding="utf-8"))["elements"]
    ways = {
        item["id"]: item["geometry"] for item in elements if "id" in item and "geometry" in item
    }
    roads: list[LineString] = []
    woods: list[BaseGeometry] = []
    for item in elements:
        tags = item.get("tags", {})
        forest = tags.get("natural") == "wood" or tags.get("landuse") == "forest"
        if item["type"] == "relation" and forest and tags.get("type") == "multipolygon":
            woods.append(relation_polygon(item, ways))
        elif item["type"] == "way" and item.get("geometry"):
            if forest:
                line = way_line(item["geometry"])
                if line.is_ring:
                    woods.append(Polygon(line))
            if tags.get("highway") and unicodedata.normalize("NFC", tags.get("name", "")) == STREET:
                roads.append(way_line(item["geometry"]))
    return line_merge(union_all(roads)), union_all(woods).buffer(-FOREST_EDGE)


def line_parts(shape: BaseGeometry) -> Iterator[BaseGeometry]:
    if shape.geom_type == "LineString":
        if shape.length >= CAR_DISTANCE:
            yield shape
    elif hasattr(shape, "geoms"):
        for member in shape.geoms:
            yield from line_parts(member)


def road_pose(road: BaseGeometry, distance: float, direction: int) -> Pose:
    point = road.interpolate(distance)
    before = road.interpolate(max(0, distance - 0.01))
    after = road.interpolate(min(road.length, distance + 0.01))
    heading = math.atan2(direction * (after.x - before.x), direction * (after.y - before.y))
    return point.x, point.y, heading


def car_footprint(x: float, z: float, heading: float) -> Polygon:
    c, s = math.cos(heading), math.sin(heading)
    rectangle = box(-CAR_HALF_WIDTH, -CAR_HALF_LENGTH, CAR_HALF_WIDTH, CAR_HALF_LENGTH)
    return affine_transform(rectangle, [c, s, -s, c, x, z])


def spawn_candidates(
    free: BaseGeometry, obstacles: BaseGeometry
) -> Iterator[tuple[float, Pose, Pose]]:
    centre = Point(0, 0)
    for road in line_parts(free):
        nearest = road.project(centre)
        for direction, low, high in (
            (1, 0, road.length - CAR_DISTANCE),
            (-1, CAR_DISTANCE, road.length),
        ):
            closest = max(low, min(nearest, high))
            for start in dict.fromkeys((closest, low, high)):
                car = road_pose(road, start + direction * CAR_DISTANCE, direction)
                if not car_footprint(*car).intersects(obstacles):
                    yield (
                        road.interpolate(start).distance(centre),
                        road_pose(road, start, direction),
                        car,
                    )


def spawn(
    roads: BaseGeometry, buildings: Sequence[Building], terrain: Terrain
) -> dict[str, list[float]]:
    # Filter in UTM before reflecting north to local south.
    left, top, right, bottom = (
        roads.envelope.union(Point(0, 0)).buffer(CAR_RADIUS + CLEARANCE).bounds
    )
    search = box(E + left, N - bottom, E + right, N - top)
    obstacles = union_all(
        [
            affine_transform(building.footprint, [1, 0, 0, -1, -E, N])
            for building in buildings
            if search.intersects(building.footprint.envelope)
        ]
    ).buffer(CLEARANCE)
    free = roads.intersection(area_shape(quad_segs=16)).difference(obstacles)
    candidates = [
        *spawn_candidates(free, obstacles),
        # Consider further points on segments where the nearest pose may hit a wall.
        *spawn_candidates(free.difference(obstacles.buffer(CAR_RADIUS + CLEARANCE)), obstacles),
    ]
    if not candidates:
        raise ValueError(f"No {CAR_DISTANCE} m of clear roadway on {STREET}")
    _, player, car = min(candidates, key=lambda candidate: candidate[0])

    def pose(point: Pose) -> list[float]:
        x, z, heading = point
        return [x, terrain.height(x, z), z, heading]

    return {"player": pose(player), "car": pose(car)}


def tree_kind(forest: BaseGeometry, x: float, z: float) -> int:
    return int(not contains_xy(forest, x, z))
