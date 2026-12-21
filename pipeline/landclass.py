# SPDX-License-Identifier: GPL-3.0-or-later
import io
import json
from collections.abc import Mapping
from pathlib import Path

import numpy as np
from numpy.typing import NDArray
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import Affine
from shapely import make_valid
from shapely.geometry import Polygon
from shapely.geometry.base import BaseGeometry

from . import area_bounds, area_shape, legacy_area
from .osm import OsmElement, relation_polygon, way_line

PAVED = {
    "asphalt",
    "cobblestone",
    "concrete",
    "concrete:lanes",
    "concrete:plates",
    "paved",
    "paving_stones",
    "sett",
}
ROAD_WIDTH = {
    "motorway": 12,
    "trunk": 9,
    "primary": 8,
    "secondary": 7,
    "tertiary": 6,
    "unclassified": 5,
    "residential": 5,
    "living_street": 4,
    "service": 3,
    "pedestrian": 4,
    "cycleway": 2.5,
    "footway": 2,
    "steps": 2,
}


def area_class(tags: Mapping[str, str]) -> int:
    landuse, leisure, natural = (tags.get(key) for key in ("landuse", "leisure", "natural"))
    if (
        natural == "water"
        or tags.get("waterway") == "riverbank"
        or landuse in {"basin", "reservoir"}
        or leisure == "swimming_pool"
    ):
        return 4
    if tags.get("area:highway") or (tags.get("highway") and tags.get("area") == "yes"):
        return 3
    if tags.get("surface") in PAVED:
        return 3
    if natural == "wood" or landuse == "forest":
        return 2
    if (
        natural == "grassland"
        or tags.get("surface") == "grass"
        or landuse in {"allotments", "grass", "meadow", "recreation_ground", "village_green"}
        or leisure in {"common", "garden", "park", "pitch"}
    ):
        return 1
    return 0


def road_width(tags: Mapping[str, str]) -> float:
    if tags.get("tunnel") not in {None, "no"}:
        return 0
    highway = tags["highway"].removesuffix("_link")
    surface = tags.get("surface")
    width = ROAD_WIDTH.get(highway, 0) if surface is None else 0
    if surface in PAVED:
        width = ROAD_WIDTH.get(highway, 2)
    if width:
        try:
            measured = float(tags.get("width", "0").removesuffix("m"))
        except ValueError:
            measured = 0
        if 0 < measured <= 100:
            return measured
    return width


def landclass(path: Path) -> NDArray[np.uint8]:
    elements: list[OsmElement] = json.loads(path.read_text(encoding="utf-8"))["elements"]
    ways = {
        item["id"]: item["geometry"]
        for item in elements
        if item["type"] == "way" and "id" in item and item.get("geometry")
    }
    shapes: list[tuple[BaseGeometry, int]] = []
    for item in elements:
        tags = item.get("tags", {})
        code = area_class(tags)
        if item["type"] == "relation" and code and tags.get("type") == "multipolygon":
            polygon = relation_polygon(item, ways)
            if not polygon.is_empty:
                shapes.append((polygon, code))
        elif item["type"] == "way" and len(geometry := item.get("geometry", [])) >= 2:
            width = road_width(tags) if tags.get("highway") and tags.get("area") != "yes" else 0
            if code or width:
                line = way_line(geometry)
                if (
                    code
                    and len(geometry) >= 4
                    and line.is_closed
                    and (not width or tags.get("area:highway"))
                ):
                    polygon = make_valid(Polygon(line))
                    if polygon.area:
                        shapes.append((polygon, code))
                elif width:
                    shapes.append((line.buffer(width / 2), 3))
    # Local z increases south. Burn by class so roads cover vegetation and water wins.
    x_min, z_min, x_max, z_max = area_bounds()
    transform = Affine.translation(x_min, z_min)
    mask = rasterize(
        sorted(shapes, key=lambda pair: pair[1]),
        out_shape=(z_max - z_min, x_max - x_min),
        transform=transform,
        dtype=np.uint8,
    )
    if not legacy_area():
        inside = rasterize([area_shape()], out_shape=mask.shape, transform=transform)
        mask[inside == 0] = 0
    return mask


def landclass_png(path: Path) -> bytes:
    buffer = io.BytesIO()
    Image.fromarray(landclass(path)).save(buffer, "PNG", optimize=True)
    return buffer.getvalue()
