# SPDX-License-Identifier: GPL-3.0-or-later
"""Tree species by OSM tag or by rule (REQ-040, A-37). The survey data has no species."""

from collections.abc import Iterable, Mapping
from typing import cast

import numpy as np
from numpy.typing import NDArray
from rasterio.warp import transform
from shapely import STRtree, contains_xy, points
from shapely.geometry.base import BaseGeometry

from . import CRS, E, N
from .appearance import tag_text
from .osm import OsmElement

# The order is the order of treeVariants in src/trees/variants.ts; "bush" is never a tree.
SPECIES = (
    "beech",
    "oak",
    "lime",
    "birch",
    "spruce",
    "fir",
    "pine",
    "bush",
    "maple",
    "chestnut",
    "fruit",
    "blue spruce",
    "larch",
    "thuja",
)
CONIFERS = frozenset({"spruce", "fir", "pine", "blue spruce", "larch", "thuja"})
# Class bytes 0 and 1 mean "some conifer" and "some broadleaf tree"; species start at 2.
FIRST_CODE = 2
MATCH_DISTANCE = 3
STREET_DISTANCE = 4
SMALL_HEIGHT = 9
TREE_FIELDS = np.dtype([("x", "<i2"), ("z", "<i2"), ("height", "<u2")])
# The species name, or None, and the leaf type: conifer True, broadleaf False, or None.
Known = tuple[str | None, bool | None]

GENERA = {
    "abies": "fir",
    "acer": "maple",
    "aesculus": "chestnut",
    "betula": "birch",
    "chamaecyparis": "thuja",
    "fagus": "beech",
    "larix": "larch",
    "malus": "fruit",
    "picea": "spruce",
    "pinus": "pine",
    "prunus": "fruit",
    "pyrus": "fruit",
    "quercus": "oak",
    "taxus": "thuja",
    "thuja": "thuja",
    "tilia": "lime",
}

# Weights per place. The shares follow the usual look of Munich garden suburbs (A-37).
MIXES = {
    "forest": {
        "spruce": 42,
        "pine": 20,
        "fir": 5,
        "larch": 5,
        "beech": 12,
        "oak": 8,
        "birch": 8,
    },
    "edge": {"spruce": 20, "pine": 14, "larch": 8, "beech": 20, "oak": 18, "birch": 20},
    "street": {"lime": 36, "maple": 30, "chestnut": 14, "oak": 8, "birch": 7, "spruce": 5},
    "garden": {
        "spruce": 14,
        "blue spruce": 7,
        "fir": 7,
        "pine": 6,
        "larch": 2,
        "birch": 15,
        "maple": 14,
        "beech": 11,
        "lime": 9,
        "oak": 8,
        "chestnut": 7,
    },
    "small garden": {
        "fruit": 38,
        "birch": 12,
        "maple": 12,
        "thuja": 18,
        "blue spruce": 8,
        "spruce": 6,
        "pine": 6,
    },
}


def chance(x: int, z: int) -> float:
    """A stable value in [0, 1) from the packed position in decimetres."""
    value = (x * 0x9E3779B1 ^ z * 0x85EBCA6B) & 0xFFFFFFFF
    value = ((value ^ value >> 15) * 0x2C1B3C6D) & 0xFFFFFFFF
    value = ((value ^ value >> 12) * 0x297A2D39) & 0xFFFFFFFF
    return (value ^ value >> 15) / 2**32


def choose(mix: Mapping[str, int], value: float, conifer: bool | None = None) -> str:
    """Pick from the weighted mix; conifer True or False keeps only that leaf type."""
    options = [
        (name, weight)
        for name, weight in mix.items()
        if conifer is None or (name in CONIFERS) == conifer
    ]
    names: tuple[str, ...]
    names, weights = zip(*options, strict=True)
    limits = np.cumsum(weights)
    return names[int(np.searchsorted(limits, value * limits[-1], side="right"))]


def mapped_species(tags: Mapping[str, str]) -> Known:
    """The species and leaf type of an OSM tree: (name or None, conifer True, False or None)."""
    species = (tag_text(tags.get("species", "")) or "").casefold()
    genus = (tag_text(tags.get("genus", "")) or "").casefold()
    if species == "picea pungens":
        return "blue spruce", True
    name = GENERA.get((species or genus).split(" ")[0])
    if name:
        return name, name in CONIFERS
    leaf = tags.get("leaf_type", "")
    return None, {"needleleaved": True, "broadleaved": False}.get(leaf)


def mapped_trees(elements: Iterable[OsmElement]) -> tuple[NDArray[np.float64], list[Known]]:
    """Local points and tags of the mapped single trees that say something about the species."""
    found: list[tuple[float, float, Known]] = []
    for item in elements:
        tags = item.get("tags", {})
        if item["type"] == "node" and tags.get("natural") == "tree":
            known = mapped_species(tags)
            if known != (None, None):
                found.append((item["lon"], item["lat"], known))
    if not found:
        return np.empty((0, 2)), []
    lons, lats, named = zip(*found, strict=True)
    # Without heights the transform returns only eastings and northings.
    easting, northing = transform("EPSG:4326", CRS, lons, lats)[:2]
    return np.column_stack((np.array(easting) - E, N - np.array(northing))), list(named)


def place_of(height: float, *, forest: bool, edge: bool, street: bool) -> str:
    if forest:
        return "forest"
    if edge:
        return "edge"
    if street:
        return "street"
    return "small garden" if height < SMALL_HEIGHT else "garden"


def assign_species(
    records: bytes,
    forest: BaseGeometry,
    edge: BaseGeometry,
    roadway: BaseGeometry,
    elements: Iterable[OsmElement],
) -> bytes:
    """One class byte per packed tree. forest and edge are areas; edge surrounds forest."""
    trees = np.frombuffer(records, dtype=TREE_FIELDS)
    x, z, height = trees["x"] / 10, trees["z"] / 10, trees["height"] / 100
    centres = points(x, z)
    in_forest, in_edge = contains_xy(forest, x, z), contains_xy(edge, x, z)
    near_road = np.zeros(len(trees), dtype=bool)
    near_road[STRtree(centres).query(roadway, "dwithin", STREET_DISTANCE)] = True

    mapped, known = mapped_trees(elements)
    nearest: dict[int, Known] = {}
    if known:
        # An (n, 2) coordinate array gives an array of points.
        nodes = cast(NDArray[np.object_], points(mapped))
        pairs, distances = STRtree(nodes).query_nearest(
            centres, max_distance=MATCH_DISTANCE, return_distance=True, all_matches=False
        )
        nearest = {
            int(tree): known[node]
            for tree, node, distance in zip(*pairs, distances, strict=True)
            if distance <= MATCH_DISTANCE
        }

    codes = bytearray()
    for index, tree in enumerate(trees):
        name, conifer = nearest.get(index, (None, None))
        if name is None:
            place = place_of(
                height[index],
                forest=in_forest[index],
                edge=in_edge[index],
                street=bool(near_road[index]),
            )
            name = choose(MIXES[place], chance(int(tree["x"]), int(tree["z"])), conifer)
        codes.append(FIRST_CODE + SPECIES.index(name))
    return bytes(codes)
