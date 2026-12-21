# SPDX-License-Identifier: GPL-3.0-or-later
import json
import sqlite3
from collections.abc import Iterable, Iterator
from contextlib import closing
from datetime import datetime
from pathlib import Path

import rasterio

from .trees import tree_tables


def common_date(values: Iterable[object], date_format: str) -> str | None:
    """Return one dataset date only if every supplied value agrees."""
    dates: set[str] = set()
    for value in values:
        if not isinstance(value, str) or not value:
            return None
        try:
            dates.add(datetime.strptime(value, date_format).date().isoformat())
        except ValueError:
            return None
    return dates.pop() if len(dates) == 1 else None


def raster_tags(folder: Path, tag: str) -> Iterator[str | None]:
    for path in sorted(folder.glob("*.tif")):
        with rasterio.open(path) as tile:
            yield tile.tags().get(tag)


def tree_dates(path: Path) -> list[str | None]:
    with closing(sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)) as con:
        if con.execute("SELECT 1 FROM sqlite_master WHERE name = 'gpkg_contents'").fetchone():
            dates: dict[str, str] = dict(
                con.execute(
                    "SELECT table_name, substr(last_change, 1, 10) "
                    "FROM gpkg_contents WHERE data_type = 'features'"
                )
            )
            return [dates.get(table) for table in tree_tables(con)]
    return []


def source_dates(
    raw: Path, lod2_dates: Iterable[str | None], osm_path: Path, tree_path: Path
) -> dict[str, str]:
    osm: dict[str, object] = json.loads(osm_path.read_text(encoding="utf-8"))
    # An acquisition tool can record downloaded_at as a UTC timestamp in the extract.
    # Overpass's timestamp_osm_base records database freshness.
    dates = {
        "lod2": common_date(lod2_dates, "%Y-%m-%d"),
        "dgm1": common_date(raster_tags(raw / "dgm1", "TIFFTAG_DATETIME"), "%Y:%m:%d %H:%M:%S"),
        "dop40": common_date(raster_tags(raw / "dop40", "BILDFLUG_DATUM"), "%d.%m.%Y"),
        "trees": common_date(tree_dates(tree_path), "%Y-%m-%d"),
        "osm": common_date([osm.get("downloaded_at")], "%Y-%m-%dT%H:%M:%SZ"),
    }
    return {dataset: date for dataset, date in dates.items() if date is not None}
