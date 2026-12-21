# SPDX-License-Identifier: GPL-3.0-or-later
"""Read the UTF-8 ALKIS Tatsächliche Nutzung district polygon archives."""

from collections.abc import Iterator, Sequence
from io import BytesIO
from pathlib import Path
from struct import unpack, unpack_from
from unicodedata import normalize
from zipfile import ZipFile

import numpy as np
import shapely
from shapely.geometry import LineString, box
from shapely.geometry.base import BaseGeometry

from . import E, N

DISTRICTS = ("09162", "09184")
SQUARE_LABELS = {"", "Marktplatz", "Verkehrsplatz"}


def street_records(data: bytes) -> Iterator[tuple[int, tuple[str, bool]]]:
    """Match dBASE record numbers to the official street-use classes."""
    count, start, size = unpack_from("<IHH", data, 4)
    columns: dict[str, slice] = {}
    offset = 1  # Field values follow the deleted-record flag.
    for index in range(32, start - 1, 32):
        name = data[index : index + 11].split(b"\0", 1)[0].decode("ascii")
        width = data[index + 16]
        columns[name] = slice(offset, offset + width)
        offset += width

    def value(row: bytes, name: str) -> str:
        return normalize("NFC", row[columns[name]].strip().decode("utf-8"))

    for i in range(count):
        row = data[start + i * size : start + (i + 1) * size]
        if row[:1] == b" ":
            use = value(row, "nutzart")
            if use == "Straßenverkehr":
                yield i + 1, (use, True)
            elif use == "Platz" and (label := value(row, "bez")) in SQUARE_LABELS:
                yield i + 1, (use, label == "Verkehrsplatz")


def local_polygon(record: bytes, area: BaseGeometry) -> BaseGeometry | None:
    """Read one 2D Polygon record in ETRS89 / UTM 32N and clip it to the local frame."""
    west, south, east, north, rings, points = unpack_from("<4dii", record, 4)
    bounds = box(west - E, N - north, east - E, N - south)
    if not area.intersects(bounds):
        return None
    starts = np.frombuffer(record, "<i4", rings, 44)
    coords = np.frombuffer(record, "<f8", points * 2, 44 + 4 * rings).reshape(-1, 2).copy()
    coords[:, 0] -= E
    coords[:, 1] = N - coords[:, 1]
    outline = shapely.multilinestrings(
        [shapely.linestrings(ring) for ring in np.split(coords, starts[1:])]
    )
    return shapely.intersection(shapely.build_area(shapely.node(outline)), area)


def district_polygons(
    path: Path, area: BaseGeometry, street_axes: Sequence[LineString] = ()
) -> Iterator[tuple[str, BaseGeometry]]:
    """Return (use, polygon) pairs for road features touching the slice."""
    shapely.prepare(area)
    axes = shapely.STRtree(street_axes)
    with ZipFile(path) as archive:
        selected = dict(street_records(archive.read("Nutzung.dbf")))
        with BytesIO(archive.read("Nutzung.shp")) as shapes:
            header = shapes.read(100)
            if unpack_from(">i", header)[0] != 9994 or unpack_from("<i", header, 32)[0] != 5:
                raise ValueError(f"{path.name}: expected a Polygon shapefile")
            while record_header := shapes.read(8):
                number, words = unpack(">ii", record_header)
                record = shapes.read(words * 2)
                if number in selected and unpack_from("<i", record)[0] == 5:
                    shape = local_polygon(record, area)
                    if shape is None or shape.is_empty:
                        continue
                    use, street = selected[number]
                    if street or axes.query(shape, predicate="crosses").size:
                        yield use, shape


def read_parcels(
    folder: Path, area: BaseGeometry, *, street_axes: Sequence[LineString] = ()
) -> BaseGeometry:
    """Clip both districts, then dissolve their boundaries on the road mesh grid."""
    from .roads import merge  # noqa: PLC0415 - roads.py imports this module (import cycle)

    return merge(
        [
            polygon
            for district in DISTRICTS
            for _, polygon in district_polygons(folder / f"tn_{district}.zip", area, street_axes)
        ]
    )
