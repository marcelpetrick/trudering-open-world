# SPDX-License-Identifier: GPL-3.0-or-later
"""Corrections of the terrain below streets (REQ-067, REQ-069).

The game has one ground height for each place. The terrain model leaves bridges out, so a street
on a bridge ran down the bank and up again. Here the ground below a street bridge follows the line
between its two ends, with steep walls at the sides. Pits of road works that the survey flight
recorded are filled.
"""

import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Any, cast

import numpy as np
import shapely
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.base import BaseGeometry

from . import STEP, E, N, area_shape
from .buildings import Building
from .osm import OsmElement, way_line
from .rasters import Terrain
from .roadgraph import drivable
from .roadwidth import FOOTWAY_WIDTH, carriageway_width, metric_width

# The code of a bridge deck among the LoD2 buildings (structure for traffic, bridge).
DECK_FUNCTION = "53001_1800"
# A walkway belongs to the bridge of a street when all of it lies this close to the street (m).
BESIDE = 8.0
# The line starts and ends this far (m) beyond the bridge, where the bank has its full height.
LANDING = 4.0
# The top of the bridge goes on for this far (m) outside the sidewalks.
COPING = 1.0
# The railing stands this far (m) outside the sidewalks, and is this high (m).
RAIL_GAP = 0.3
RAIL_HEIGHT = 1.1
# Ground that a bridge lifts by more than this (m) is drawn as concrete.
WALL_RISE = 0.5
# (x, z, radius) in m of pits on streets in the survey of the terrain: the road works at the
# junction of Truderinger Straße and Bajuwarenstraße, 0.5 to 0.9 m deep, and a shaft of 3 m
# beside Salzmesserstraße. Both lie only in the third circle.
PITS = ((-2156, -1238, 9), (-2081, -1538, 3))
# Rounds of the filling; the ground of a pit of 9 m then changes by less than 1 mm a round.
FILL_ROUNDS = 400


@dataclass(frozen=True)
class Deck:
    """A bridge: the middle of its street from landing to landing, and its half width.

    The half width reaches to the outer edge of the sidewalks. ways: the OSM ways on the bridge.
    """

    line: LineString
    half: float
    ways: frozenset[int]


def flat_band(line: LineString, half: float) -> Polygon:
    return cast("Polygon", line.buffer(half, cap_style="flat", join_style="mitre"))


def extended(line: LineString, length: float) -> LineString:
    """The line with both ends moved on by the length."""
    points = np.asarray(line.coords)
    ahead = [points[0] - points[1], points[-1] - points[-2]]
    first, last = (way * length / math.hypot(*way) for way in ahead)
    return LineString([points[0] + first, *points[1:-1], points[-1] + last])


def bridges(elements: Iterable[OsmElement]) -> list[OsmElement]:
    """The mapped ways of the area that run over a bridge."""
    area = area_shape()
    return [
        item
        for item in elements
        if item["type"] == "way"
        and "highway" in item.get("tags", {})
        and item["tags"].get("bridge", "no") != "no"
        and way_line(item["geometry"]).intersects(area)
    ]


def decks(elements: Iterable[OsmElement]) -> list[Deck]:
    """The bridges with lanes for cars. A bridge for walkers alone stays out of the ground."""
    ways = bridges(elements)
    walks = [
        (item["id"], way_line(item["geometry"]), metric_width(item["tags"].get("width")))
        for item in ways
        if not drivable(item["tags"])
    ]
    found = []
    for item in ways:
        if not drivable(item["tags"]):
            continue
        line = extended(way_line(item["geometry"]), LANDING)
        half, on_deck = carriageway_width(item["tags"]) / 2, {item["id"]}
        for identifier, walk, width in walks:
            away = max(line.distance(Point(point)) for point in walk.coords)
            if away <= BESIDE:
                half = max(half, away + (width or FOOTWAY_WIDTH) / 2)
                on_deck.add(identifier)
        found.append(Deck(line, half, frozenset(on_deck)))
    return found


def bridge_ways(elements: Iterable[OsmElement]) -> set[int]:
    """The ways that are drawn on a bridge, because the ground below them is lifted."""
    return {way for deck in decks(elements) for way in deck.ways}


def bridge_area(elements: Iterable[OsmElement]) -> BaseGeometry:
    """The area of the streets and sidewalks on bridges.

    In the survey this area belongs to the railway below, so the area of the street ends there.
    """
    return shapely.union_all([flat_band(deck.line, deck.half) for deck in decks(elements)])


def level(terrain: Terrain, deck: Deck) -> BaseGeometry:
    """Lift the ground below the bridge to the line between its ends; return the concrete parts.

    Every corner of a grid cell that the top touches is lifted, so the top is even up to its
    edge. The wall is the next cell. The concrete is the lifted top and the walls.
    """
    half = deck.half + COPING
    top = flat_band(deck.line, half)
    rows, cols = terrain.grid.shape
    x0, z0, x1, z1 = top.buffer(2 * STEP).bounds
    i0, j0 = (max(0, math.floor(v / STEP)) for v in (x0 - terrain.x_min, z0 - terrain.z_min))
    i1, j1 = (math.ceil(v / STEP) + 1 for v in (x1 - terrain.x_min, z1 - terrain.z_min))
    window = np.s_[j0 : min(j1, rows), i0 : min(i1, cols)]
    height, width = terrain.grid[window].shape
    x, z = np.meshgrid(
        terrain.x_min + STEP * (i0 + np.arange(width)),
        terrain.z_min + STEP * (j0 + np.arange(height)),
    )
    cells = shapely.box(x[:-1, :-1], z[:-1, :-1], x[1:, 1:], z[1:, 1:])
    touched = shapely.area(shapely.intersection(cells, top)) > 0
    lifted = np.zeros(x.shape, dtype=bool)
    for corner in np.s_[:-1, :-1], np.s_[:-1, 1:], np.s_[1:, :-1], np.s_[1:, 1:]:
        lifted[corner] |= touched
    # Beyond the ends the street lies on its bank already.
    lifted &= shapely.intersects_xy(flat_band(deck.line, half + 2 * STEP), x, z)
    share = shapely.line_locate_point(deck.line, shapely.points(x, z), normalized=True)
    start, end = (terrain.height(*deck.line.coords[k]) for k in (0, -1))
    before = terrain.grid[window].astype(int)
    after = np.where(lifted, np.rint(100 * (start + (end - start) * share)), before).astype(int)
    terrain.grid[window] = after
    high = after - before > 100 * WALL_RISE
    # The two triangles of a cell as in Ground.heights (pipeline/roads.py).
    nw, ne, sw, se = (
        np.stack([x, z, high], axis=-1)[corner].reshape(-1, 3)
        for corner in (np.s_[:-1, :-1], np.s_[:-1, 1:], np.s_[1:, :-1], np.s_[1:, 1:])
    )
    triangles = np.concatenate([np.stack([nw, sw, ne], axis=1), np.stack([sw, se, ne], axis=1)])
    concrete = triangles[triangles[:, :, 2].any(axis=1)]
    return shapely.union_all(shapely.polygons(concrete[:, :, :2]))


def fill_pits(terrain: Terrain, pits: Sequence[tuple[int, int, int]] = PITS) -> None:
    """Span the ground over each pit from its rim, as an even skin (mean of the neighbours)."""
    rows, cols = terrain.grid.shape
    x = terrain.x_min + STEP * np.arange(cols)
    z = terrain.z_min + STEP * np.arange(rows)[:, None]
    for pit_x, pit_z, radius in pits:
        inside = np.argwhere(np.hypot(x - pit_x, z - pit_z) <= radius)
        if not len(inside):
            continue
        j0, i0 = inside.min(axis=0) - 1
        j1, i1 = inside.max(axis=0) + 2
        skin = terrain.grid[j0:j1, i0:i1].astype(float)
        j, i = inside[:, 0] - j0, inside[:, 1] - i0
        for _ in range(FILL_ROUNDS):
            skin[j, i] = (skin[j - 1, i] + skin[j + 1, i] + skin[j, i - 1] + skin[j, i + 1]) / 4
        terrain.grid[j0:j1, i0:i1] = np.rint(skin)


def lift_streets(
    terrain: Terrain, elements: Iterable[OsmElement]
) -> tuple[list[Deck], BaseGeometry]:
    """Correct the ground below the streets; return the bridges and their concrete parts."""
    found = decks(elements)
    concrete = shapely.union_all([level(terrain, deck) for deck in found])
    fill_pits(terrain)
    return found, concrete


def without_decks(buildings: Iterable[Building], found: Sequence[Deck]) -> list[Building]:
    """Leave out the surveyed decks where the street now runs over the lifted ground."""
    streets = shapely.union_all([deck.line for deck in found])
    return [
        building
        for building in buildings
        if building.function != DECK_FUNCTION
        or not affine_transform(building.footprint, (1, 0, 0, -1, -E, N)).intersects(streets)
    ]


def railings(deck: Deck) -> list[dict[str, Any]]:
    """The fences of streetlife.json along both sides of the bridge."""
    away = deck.half + RAIL_GAP
    return [
        {
            "p": np.round(deck.line.offset_curve(side).coords, 2).tolist(),
            "h": RAIL_HEIGHT,
            "look": "mesh",
            "rail": True,
        }
        for side in (away, -away)
    ]
