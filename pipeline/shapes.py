# SPDX-License-Identifier: GPL-3.0-or-later
"""Per-building eave height and storey count, derived from LoD2 only (no OSM values)."""

import gzip
import json
from collections.abc import Mapping

SHAPE_FIELDS = ("eaveCm", "storeys")
SHAPE_TABLE_FILENAME = "building-shape.json.gz"


def gzip_json(data: object) -> bytes:
    """Encode UTF-8 JSON deterministically: fixed separators, no timestamp in the gzip header."""
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return gzip.compress((encoded + "\n").encode("utf-8"), mtime=0)


def shape_table(shapes: Mapping[int, tuple[int, int]]) -> bytes:
    rows = {str(key): list(value) for key, value in sorted(shapes.items())}
    return gzip_json({"fields": SHAPE_FIELDS, "rows": rows})
