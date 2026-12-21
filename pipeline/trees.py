# SPDX-License-Identifier: GPL-3.0-or-later
import re
import sqlite3
import struct
from contextlib import closing
from pathlib import Path
from typing import cast

import numpy as np
from numpy.typing import NDArray
from shapely import STRtree, from_wkb, get_parts, intersects_xy, points, prepare
from shapely.geometry import Point
from shapely.geometry.base import BaseGeometry

from . import E, N, circles, inside_area, projected_bounds
from .osm import tree_kind

TREE_RECORD = struct.Struct("<hhH")
TREE_FIELDS = np.dtype([("x", "<i2"), ("z", "<i2"), ("height", "<u2")])
# The walker and the car use the same trunk circle in src/game/collision.ts.
TRUNK_RADIUS = 0.25
# REQ-037: a trunk centre this close to the road moves, so no tree stands within 0.5 m of it.
ROAD_CLEARANCE = 0.5
# Give transplanted trees 0.5 m of centre clearance plus 2 cm for the road mesh grid.
ROADSIDE_CLEARANCE = 0.52
MAX_SHIFT = 30  # decimetres

ENVELOPE_BYTES = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}


def geopackage_point(blob: bytes) -> Point:
    # The envelope size comes from bits 1–3 of the GeoPackage flags byte.
    offset = 8 + ENVELOPE_BYTES[(blob[3] >> 1) & 7]
    # The tree layers hold only points.
    return cast(Point, from_wkb(blob[offset:]))


def tree_tables(con: sqlite3.Connection) -> list[str]:
    tables = con.execute(
        "SELECT table_name FROM gpkg_geometry_columns WHERE column_name = 'geom' "
        "ORDER BY table_name"
    )
    return [table for (table,) in tables if re.fullmatch(r"[0-9]+_trees", table)]


def read_trees(path: Path, forest: BaseGeometry) -> tuple[bytes, bytes]:
    records, kinds = bytearray(), bytearray()
    west, south, east, north = projected_bounds(margin=0)
    bounds = (west, east, south, north)
    with closing(sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)) as con:
        for table in tree_tables(con):
            query = f"""
                SELECT t.geom, t.baumhoehe
                FROM "rtree_{table}_geom" AS r JOIN "{table}" AS t ON t.fid = r.id
                WHERE r.maxx >= ? AND r.minx <= ? AND r.maxy >= ? AND r.miny <= ?
                ORDER BY t.fid
            """  # noqa: S608 - table names come from the GeoPackage metadata, values are bound
            for blob, height in con.execute(query, bounds):
                point = geopackage_point(blob)
                x, z = point.x - E, N - point.y
                if inside_area(x, z):
                    records.extend(
                        TREE_RECORD.pack(
                            round(x * 10),
                            round(z * 10),
                            round(height * 100),
                        )
                    )
                    kinds.append(tree_kind(forest, x, z))
    return bytes(records), bytes(kinds)


def roadside_offsets() -> NDArray[np.int64]:
    # Search the actual packing grid. At equal distance prefer the lower x, then z.
    axis = np.arange(-MAX_SHIFT, MAX_SHIFT + 1)
    x, z = np.broadcast_arrays(axis[:, None], axis)
    squared = (x**2 + z**2).ravel()
    order = np.argsort(squared, kind="stable")
    order = order[squared[order] <= MAX_SHIFT**2]
    return np.column_stack((x.ravel()[order], z.ravel()[order]))


def closest_roadside(
    centre: NDArray[np.int16],
    offsets: NDArray[np.int64],
    road: STRtree,
    roadside: BaseGeometry,
) -> NDArray[np.int64] | None:
    candidates = centre + offsets
    inside = np.zeros(len(candidates), dtype=bool)
    for x, z, radius in circles():
        delta = candidates - (x * 10, z * 10)
        inside |= (delta**2).sum(axis=1) <= (radius * 10) ** 2
    candidates = candidates[inside]
    x, z = (candidates / 10).T
    candidates = candidates[intersects_xy(roadside, x, z)]
    blocked = road.query(points(candidates / 10), predicate="dwithin", distance=ROADSIDE_CLEARANCE)[
        0
    ]
    clear = np.ones(len(candidates), dtype=bool)
    clear[blocked] = False
    return candidates[clear][0] if clear.any() else None


def trunk_contacts(road: STRtree, centres: NDArray[np.int16], distance: float) -> NDArray[np.intp]:
    return np.unique(road.query(points(centres / 10), predicate="dwithin", distance=distance)[0])


def fit_trees(
    records: bytes, kinds: bytes, roadway: BaseGeometry, roadside: BaseGeometry
) -> tuple[bytes, bytes, dict[str, int]]:
    """Move trunks on or near the road to the closest clear verge or sidewalk within 3 m."""
    trees = np.frombuffer(records, dtype=TREE_FIELDS).copy()
    centres = np.column_stack((trees["x"], trees["z"]))
    road = STRtree(get_parts(roadway))
    prepare(roadside)
    touching = trunk_contacts(road, centres, TRUNK_RADIUS)
    contacts = trunk_contacts(road, centres, ROAD_CLEARANCE)
    keep = np.ones(len(trees), dtype=bool)
    offsets = roadside_offsets()
    for index in contacts:
        fitted = closest_roadside(centres[index], offsets, road, roadside)
        if fitted is None:
            keep[index] = False
        else:
            centres[index] = fitted
    trees["x"], trees["z"] = centres.T
    dropped = int((~keep).sum())
    stats = {
        "before": len(touching),
        "near": len(contacts),
        "after": len(trunk_contacts(road, centres[keep], ROAD_CLEARANCE)),
        "moved": len(contacts) - dropped,
        "dropped": dropped,
    }
    return trees[keep].tobytes(), np.frombuffer(kinds, dtype=np.uint8)[keep].tobytes(), stats
