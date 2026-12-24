# SPDX-License-Identifier: GPL-3.0-or-later
"""Carriageway widths after research.md §15.3, shared by street signs and roads."""

import math
from collections.abc import Iterable, Mapping

from shapely.geometry import Point, Polygon
from shapely.geometry.base import BaseGeometry

# Class defaults in metres. motorway, trunk and linear pedestrian roads have no row
# in §15.3; their values are set for the first build.
CLASS_WIDTHS = {
    "motorway": 7.0,
    "trunk": 7.0,
    "primary": 6.5,
    "secondary": 6.5,
    "tertiary": 6,
    "unclassified": 5.4,
    "residential": 5.4,
    "living_street": 4.5,
    "service": 3.5,
    "pedestrian": 4.0,
    "track": 3,
}
LANE_WIDTHS = {
    "motorway": 3.5,
    "trunk": 3.5,
    "primary": 3.25,
    "secondary": 3.25,
    "tertiary": 3,
    "unclassified": 2.7,
    "residential": 2.7,
    "living_street": 2.7,
    "service": 3,
}
DRIVEWAY_WIDTH = 3
# Default footway width (research.md §15.3).
FOOTWAY_WIDTH = 1.8
# A one-way road without a valid `lanes` tag has one lane.
ONE_WAY = {"yes", "-1"}
# A mapped carriageway polygon sets the edge at junctions inside it or this close to it.
POLYGON_REACH = 2


def road_class(value: str) -> str:
    return value.removesuffix("_link")


def metric_width(value: str | None) -> float | None:
    try:
        # float(None) raises the TypeError handled below.
        width = float(value)  # type: ignore[arg-type]
    except TypeError, ValueError:
        return None
    return width if 0 < width < math.inf else None


def lane_count(value: str | None) -> int | None:
    return int(value) if value is not None and value.isdecimal() and int(value) > 0 else None


def carriageway_width(tags: Mapping[str, str]) -> float:
    """Return the width from rules 2 to 4: metric `width`, lanes, class default."""
    kind = road_class(tags.get("highway", ""))
    default = DRIVEWAY_WIDTH if tags.get("service") == "driveway" else CLASS_WIDTHS[kind]
    width = metric_width(tags.get("width"))
    if width is not None:
        return width
    lanes = lane_count(tags.get("lanes"))
    if lanes is None and tags.get("oneway") in ONE_WAY:
        lanes = 1
    if lanes is not None and kind in LANE_WIDTHS:
        return lanes * LANE_WIDTHS[kind]
    return default


def is_carriageway_area(tags: Mapping[str, str]) -> bool:
    """True for a mapped area of a road that cars use; a pedestrian area is no carriageway."""
    kind = road_class(tags.get("area:highway", ""))
    return kind in CLASS_WIDTHS and kind != "pedestrian"


def polygon_edge(line: BaseGeometry, width: float, polygon: Polygon) -> float | None:
    """Return the edge of a mapped carriageway polygon, or None where it does not fit.

    The polygon fits when the centreline runs through it and no vertex of its
    outline lies more than one full `width` from that part of the centreline.
    The farthest outline vertex then gives the edge.
    """
    inside = line.intersection(polygon)
    if inside.length == 0:
        return None
    edge = max(inside.distance(Point(xy)) for xy in polygon.exterior.coords)
    return edge if edge <= width else None


def polygons_near(polygons: Iterable[Polygon], point: Point) -> list[Polygon]:
    """Return the polygons that contain `point` or lie within POLYGON_REACH of it."""
    return [polygon for polygon in polygons if polygon.distance(point) <= POLYGON_REACH]


def half_width(line: BaseGeometry, width: float, polygons: Iterable[Polygon]) -> float:
    """Return half the carriageway width of a centreline (rule 1, else width / 2).

    The farthest edge of the fitting polygons wins. Pass only the polygons that
    apply at the spot in question, for example `polygons_near` a junction.
    """
    edges = [polygon_edge(line, width, polygon) for polygon in polygons]
    return max((edge for edge in edges if edge is not None), default=width / 2)
