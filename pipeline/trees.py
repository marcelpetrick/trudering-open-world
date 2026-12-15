# SPDX-License-Identifier: GPL-3.0-or-later
import re
import sqlite3
import struct
from contextlib import closing

from shapely import from_wkb

from . import RADIUS, E, N
from .osm import tree_kind

TREE_RECORD = struct.Struct("<hhH")

ENVELOPE_BYTES = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}


def geopackage_point(blob):
    # The envelope size comes from bits 1–3 of the GeoPackage flags byte.
    offset = 8 + ENVELOPE_BYTES[(blob[3] >> 1) & 7]
    return from_wkb(blob[offset:])


def tree_tables(con):
    tables = con.execute(
        "SELECT table_name FROM gpkg_geometry_columns WHERE column_name = 'geom' "
        "ORDER BY table_name"
    )
    return [table for (table,) in tables if re.fullmatch(r"[0-9]+_trees", table)]


def read_trees(path, forest):
    records, kinds = bytearray(), bytearray()
    bounds = (E - RADIUS, E + RADIUS, N - RADIUS, N + RADIUS)
    with closing(sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)) as con:
        for table in tree_tables(con):
            query = f"""
                SELECT t.geom, t.baumhoehe
                FROM "rtree_{table}_geom" AS r JOIN "{table}" AS t ON t.fid = r.id
                WHERE r.maxx >= ? AND r.minx <= ? AND r.maxy >= ? AND r.miny <= ?
                ORDER BY t.fid
            """
            for blob, height in con.execute(query, bounds):
                point = geopackage_point(blob)
                x, z = point.x - E, N - point.y
                if x * x + z * z <= RADIUS**2:
                    records.extend(
                        TREE_RECORD.pack(
                            round(x * 10),
                            round(z * 10),
                            round(height * 100),
                        )
                    )
                    kinds.append(tree_kind(forest, x, z))
    return bytes(records), bytes(kinds)
