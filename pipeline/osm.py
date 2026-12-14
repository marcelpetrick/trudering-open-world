# SPDX-License-Identifier: GPL-3.0-or-later
import json
import math
import unicodedata

from rasterio.warp import transform
from shapely import contains_xy, line_merge, union_all
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import polygonize

from . import CRS, RADIUS, E, N

STREET = "Turnerstraße"
FOREST_EDGE = 25
CAR_DISTANCE = 4


def way_line(geometry):
    lons, lats = zip(*[(point["lon"], point["lat"]) for point in geometry], strict=True)
    easting, northing = transform("EPSG:4326", CRS, lons, lats)
    return LineString([(e - E, N - n) for e, n in zip(easting, northing, strict=True)])


def forest_relation(element, ways):
    boundaries = {"outer": [], "inner": []}
    for member in element["members"]:
        role = member["role"] or "outer"
        if member["type"] == "way" and role in boundaries:
            geometry = member.get("geometry") or ways.get(member["ref"])
            if geometry:
                boundaries[role].append(way_line(geometry))
    outer = union_all(list(polygonize(boundaries["outer"])))
    inner = union_all(list(polygonize(boundaries["inner"])))
    return outer.difference(inner)


def read_osm(path):
    elements = json.loads(path.read_text(encoding="utf-8"))["elements"]
    ways = {
        item["id"]: item["geometry"] for item in elements if "id" in item and "geometry" in item
    }
    roads, woods = [], []
    for item in elements:
        tags = item.get("tags", {})
        forest = tags.get("natural") == "wood" or tags.get("landuse") == "forest"
        if item["type"] == "relation" and forest and tags.get("type") == "multipolygon":
            woods.append(forest_relation(item, ways))
        elif item["type"] == "way" and item.get("geometry"):
            if forest:
                line = way_line(item["geometry"])
                if line.is_ring:
                    woods.append(Polygon(line))
            if tags.get("highway") and unicodedata.normalize("NFC", tags.get("name", "")) == STREET:
                roads.append(way_line(item["geometry"]))
    return line_merge(union_all(roads)), union_all(woods).buffer(-FOREST_EDGE)


def line_parts(shape):
    if shape.geom_type == "LineString":
        if shape.length >= CAR_DISTANCE:
            yield shape
    elif hasattr(shape, "geoms"):
        for member in shape.geoms:
            yield from line_parts(member)


def spawn(roads, buildings, terrain):
    # A small buffer keeps the endpoints of clipped road sections off the walls.
    search_area = roads.buffer(1).envelope
    obstacles = union_all(
        [
            building.footprint
            for building in buildings
            if search_area.intersects(building.footprint.envelope)
        ]
    ).buffer(0.01)
    circle = Point(0, 0).buffer(RADIUS)
    free = roads.intersection(circle).difference(obstacles)
    centre = Point(0, 0)
    candidates = []
    for road in line_parts(free):
        nearest = road.project(centre)
        for direction in (1, -1):
            start = (
                min(nearest, road.length - CAR_DISTANCE)
                if direction > 0
                else max(nearest, CAR_DISTANCE)
            )
            end = start + direction * CAR_DISTANCE
            candidates.append((road.interpolate(start).distance(centre), road, start, end))
    if not candidates:
        raise ValueError(f"No {CAR_DISTANCE} m of clear roadway on {STREET}")
    _, road, start, end = min(candidates, key=lambda candidate: candidate[0])
    direction = math.copysign(1, end - start)

    def pose(distance):
        point = road.interpolate(distance)
        before = road.interpolate(max(0, distance - 0.01))
        after = road.interpolate(min(road.length, distance + 0.01))
        heading = math.atan2(direction * (after.x - before.x), direction * (after.y - before.y))
        return [point.x, terrain.height(point.x, point.y), point.y, heading]

    return {"player": pose(start), "car": pose(end)}


def tree_kind(forest, x, z):
    return int(not contains_xy(forest, x, z))
