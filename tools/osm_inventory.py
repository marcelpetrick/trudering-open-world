#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Marcel Petrick
"""Summarise data/raw/osm.json: tag coverage and feature counts relevant for the game world."""

import collections
import json
import math
import pathlib
import sys
from collections.abc import Mapping, Sequence
from itertools import pairwise

RAW = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw" / "osm.json"
LAT0 = 48.119
M_LAT = 111_320.0
M_LON = 111_320.0 * math.cos(math.radians(LAT0))

Point = Mapping[str, float]


def xy(p: Point) -> tuple[float, float]:
    return p["lon"] * M_LON, p["lat"] * M_LAT


def area(geom: Sequence[Point]) -> float:
    pts = [xy(p) for p in geom]
    s = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1], strict=True):
        s += x1 * y2 - x2 * y1
    return abs(s) / 2


def length(geom: Sequence[Point]) -> float:
    pts = [xy(p) for p in geom]
    return sum(math.dist(a, b) for a, b in pairwise(pts))


def pct(n: float, d: float) -> str:
    return f"{100 * n / d:.1f}%" if d else "-"


def main() -> None:  # noqa: PLR0915 - one report, read top to bottom
    els = json.loads(RAW.read_text())["elements"]
    ways = [e for e in els if e["type"] == "way" and "geometry" in e]
    nodes = [e for e in els if e["type"] == "node"]
    rels = [e for e in els if e["type"] == "relation"]
    out: list[str] = []
    p = out.append
    p(f"elements: {len(els)} (nodes {len(nodes)}, ways {len(ways)}, relations {len(rels)})")

    b = [w for w in ways if "building" in w.get("tags", {})]
    t = [w["tags"] for w in b]
    p(
        f"\n## buildings (ways): {len(b)}  + relations: "
        f"{sum('building' in r.get('tags', {}) for r in rels)}"
    )
    for k in [
        "building:levels",
        "height",
        "roof:shape",
        "roof:levels",
        "roof:colour",
        "building:colour",
        "building:material",
        "roof:material",
        "addr:housenumber",
        "name",
        "start_date",
    ]:
        n = sum(k in x for x in t)
        p(f"- {k}: {n} ({pct(n, len(t))})")
    p(
        "- building values: "
        + ", ".join(
            f"{k}={v}" for k, v in collections.Counter(x["building"] for x in t).most_common(15)
        )
    )
    p(
        "- roof:shape values: "
        + ", ".join(
            f"{k}={v}"
            for k, v in collections.Counter(
                x["roof:shape"] for x in t if "roof:shape" in x
            ).most_common(10)
        )
    )
    p(
        "- building:levels values: "
        + ", ".join(
            f"{k}={v}"
            for k, v in collections.Counter(
                x["building:levels"] for x in t if "building:levels" in x
            ).most_common(10)
        )
    )
    areas = sorted(area(w["geometry"]) for w in b)
    if areas:
        p(
            f"- footprint area m2: median {areas[len(areas) // 2]:.0f}, "
            f"p90 {areas[int(len(areas) * 0.9)]:.0f}, max {areas[-1]:.0f}"
        )
    bp = sum("building:part" in w.get("tags", {}) for w in ways)
    p(f"- building:part ways: {bp}")

    hw: collections.defaultdict[str, float] = collections.defaultdict(float)
    hwn: collections.Counter[str] = collections.Counter()
    surf = 0
    lanes = 0
    maxspeed = 0
    width = 0
    names: set[str] = set()
    for w in ways:
        tg = w.get("tags", {})
        if "highway" in tg:
            hw[tg["highway"]] += length(w["geometry"])
            hwn[tg["highway"]] += 1
            surf += "surface" in tg
            lanes += "lanes" in tg
            maxspeed += "maxspeed" in tg
            width += "width" in tg
            if "name" in tg:
                names.add(tg["name"])
    n_hw = sum(hwn.values())
    p(f"\n## highways: {n_hw} ways, {sum(hw.values())/1000:.1f} km, {len(names)} named streets")
    for k, v in sorted(hw.items(), key=lambda kv: -kv[1])[:18]:
        p(f"- {k}: {hwn[k]} ways, {v/1000:.1f} km")
    p(
        f"- tag coverage: surface {pct(surf, n_hw)}, lanes {pct(lanes, n_hw)}, "
        f"maxspeed {pct(maxspeed, n_hw)}, width {pct(width, n_hw)}"
    )

    rw: collections.defaultdict[str, float] = collections.defaultdict(float)
    for w in ways:
        tg = w.get("tags", {})
        if "railway" in tg:
            rw[tg["railway"]] += length(w["geometry"])
    p(
        "\n## railway: "
        + ", ".join(f"{k} {v/1000:.1f} km" for k, v in sorted(rw.items(), key=lambda kv: -kv[1]))
    )

    def poly_area(key: str, closed_only: bool = True) -> collections.defaultdict[str, float]:
        acc: collections.defaultdict[str, float] = collections.defaultdict(float)
        for w in ways:
            tg = w.get("tags", {})
            if key in tg and w["geometry"][0] == w["geometry"][-1]:
                acc[tg[key]] += area(w["geometry"])
        for r in rels:
            tg = r.get("tags", {})
            if key in tg:
                for m in r.get("members", []):
                    if (
                        m.get("role") == "outer"
                        and m.get("geometry")
                        and m["geometry"][0] == m["geometry"][-1]
                    ):
                        acc[tg[key]] += area(m["geometry"])
        return acc

    for key in ["landuse", "natural", "leisure"]:
        acc = poly_area(key)
        p(f"\n## {key} (closed polygons, ha)")
        for k, v in sorted(acc.items(), key=lambda kv: -kv[1])[:12]:
            p(f"- {k}: {v/10000:.1f} ha")

    trees = [n for n in nodes if n.get("tags", {}).get("natural") == "tree"]
    p(f"\n## single trees (natural=tree nodes): {len(trees)}")
    for k in ["species", "genus", "leaf_type", "height", "circumference"]:
        p(f"- {k}: {pct(sum(k in n['tags'] for n in trees), len(trees))}")
    p(
        "- genus: "
        + ", ".join(
            f"{k}={v}"
            for k, v in collections.Counter(
                n["tags"].get("genus") for n in trees if "genus" in n["tags"]
            ).most_common(8)
        )
    )
    forests = [
        w
        for w in ways
        if w.get("tags", {}).get("landuse") == "forest"
        or w.get("tags", {}).get("natural") == "wood"
    ]
    p(
        "- forest leaf_type: "
        + ", ".join(
            f"{k}={v}"
            for k, v in collections.Counter(
                w["tags"].get("leaf_type", "?") for w in forests
            ).most_common()
        )
    )
    hedges = [w for w in ways if w.get("tags", {}).get("barrier") == "hedge"]
    p(f"- hedges: {len(hedges)}, {sum(length(w['geometry']) for w in hedges)/1000:.1f} km")
    water = [w for w in ways if "waterway" in w.get("tags", {})]
    p(f"- waterways: {len(water)}")

    p("\n## named points of interest (sample)")
    poi: collections.defaultdict[str, list[str]] = collections.defaultdict(list)
    for e in els:
        tg = e.get("tags", {})
        if "name" not in tg:
            continue
        for k in [
            "amenity",
            "railway",
            "public_transport",
            "leisure",
            "place",
            "historic",
            "tourism",
        ]:
            if k in tg and not (k == "railway" and e["type"] == "way") and "highway" not in tg:
                poi[f"{k}={tg[k]}"].append(tg["name"])
                break
    for k, labels in sorted(poi.items(), key=lambda kv: -len(kv[1])):
        if k.split("=")[1] in (
            "place_of_worship",
            "school",
            "station",
            "kindergarten",
            "park",
            "suburb",
            "quarter",
            "neighbourhood",
            "pitch",
            "sports_centre",
            "library",
            "townhall",
            "fire_station",
            "playground",
            "stop_position",
            "halt",
            "pub",
            "restaurant",
            "biergarten",
            "swimming_pool",
            "nature_reserve",
        ):
            uniq = sorted(set(labels))
            p(
                f"- {k} ({len(labels)}): "
                + "; ".join(uniq[:14])
                + (" ..." if len(uniq) > 14 else "")
            )
    print("\n".join(out))


if __name__ == "__main__":
    main()
    sys.exit()
