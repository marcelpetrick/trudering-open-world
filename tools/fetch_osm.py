#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Marcel Petrick
"""Download the raw OpenStreetMap extract for Trudering / Waldtrudering via Overpass."""

import json
import pathlib
import sys
import time

import requests
from rasterio.warp import transform_bounds

# Support `python3 tools/fetch_osm.py` from the repository documentation.
if not __package__:
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from pipeline import CRS, projected_bounds

WEST, SOUTH, EAST, NORTH = transform_bounds(CRS, "EPSG:4326", *projected_bounds())
BBOX = (SOUTH, WEST, NORTH, EAST)
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw" / "osm.json"
# Mirrors are tried in order; the main instance is often overloaded (HTTP 502/504).
ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
HEADERS = {
    "User-Agent": "trudering-open-world-map-builder/0.1",
    "Accept": "application/json",
}

QUERY = f"""
[out:json][timeout:180][bbox:{BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]}];
(
  way["building"];
  relation["building"];
  way["building:part"];
  way["highway"];
  way["area:highway"];
  node["highway"="crossing"];
  node["highway"="traffic_signals"];
  node["highway"="street_lamp"];
  node["highway"="bus_stop"];
  node["barrier"];
  node["kerb"];
  way["railway"];
  way["amenity"];
  way["landuse"];
  relation["landuse"];
  way["natural"];
  relation["natural"];
  way["leisure"];
  relation["leisure"];
  way["waterway"];
  way["barrier"];
  node["natural"="tree"];
  node["amenity"]["name"];
  node["amenity"~"^(bench|waste_basket|bicycle_parking|post_box)$"];
  node["traffic_sign"];
  node["railway"="station"];
  node["public_transport"="station"];
  node["shop"]["name"];
  node["place"];
);
out body geom qt;
"""


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    for url in ENDPOINTS:
        try:
            print("querying", url, file=sys.stderr)
            r = requests.post(url, data={"data": QUERY}, timeout=300, headers=HEADERS)
            r.raise_for_status()
            data = r.json()
            OUT.write_text(json.dumps(data))
            print(f"wrote {OUT} with {len(data['elements'])} elements", file=sys.stderr)
            return
        except Exception as e:  # try the next mirror
            print("failed:", e, file=sys.stderr)
            time.sleep(5)
    sys.exit(1)


if __name__ == "__main__":
    main()
