# SPDX-License-Identifier: GPL-3.0-or-later
import argparse
import json
from pathlib import Path

from . import CRS, EXTENT, GRID_SIZE, RADIUS, STEP, E, N
from .buildings import collision, read_buildings
from .glb import glb
from .osm import read_osm, spawn
from .rasters import Orthophoto, mosaic, terrain
from .source_dates import source_dates
from .trees import read_trees

ATTRIBUTION = [
    {
        "what": source,
        "text": (
            "Datenquelle: Bayerische Vermessungsverwaltung – "
            "www.geodaten.bayern.de, CC BY 4.0, verändert"
        ),
        "licence": "CC BY 4.0",
        "url": "https://www.geodaten.bayern.de",
    }
    for source in ("LoD2 buildings", "DGM1 terrain", "DOP40 ground and roof colours", "Einzelbäume")
] + [
    {
        "what": "Street spawn points and forest extent",
        "text": "© OpenStreetMap contributors, available under the ODbL",
        "licence": "ODbL 1.0",
        "url": "https://www.openstreetmap.org/copyright",
    }
]


def build(raw, out):
    if out.resolve().is_relative_to(raw.resolve()):
        raise ValueError("Output must be outside the raw input directory")
    ground = terrain(raw / "dgm1")
    photo = Orthophoto(*mosaic(raw / "dop40", 3, "int16", -1))
    lod2_dates = []
    buildings = list(read_buildings(raw / "lod2", tile_dates=lod2_dates))
    osm_path = raw / "osm.json"
    tree_path = raw / "trees" / "124028_baeume.gpkg"
    roads, forest = read_osm(osm_path)
    trees = read_trees(tree_path, forest)
    starts = spawn(roads, buildings, ground)
    model, fallbacks = glb(buildings, ground.base, photo)
    products = {
        "terrain": ("terrain.bin", ground.grid.tobytes()),
        "ground": ("ground.webp", photo.webp()),
        "buildings": ("buildings.glb", model),
        "trees": ("trees.bin", trees),
        "collision": ("collision.bin", collision(buildings)),
    }
    manifest = {
        "format": 1,
        "pipelineVersion": (Path(__file__).resolve().parents[1] / "VERSION")
        .read_text(encoding="utf-8")
        .strip(),
        "crs": CRS,
        "origin": {"e": E, "n": N, "h": ground.base},
        "radius": RADIUS,
        "extent": EXTENT,
        "counts": {"buildings": len(buildings), "trees": len(trees) // 8},
        "terrain": {
            "width": GRID_SIZE,
            "height": GRID_SIZE,
            "step": STEP,
            "xMin": -EXTENT,
            "zMin": -EXTENT,
            "heightUnit": 0.01,
        },
        "spawn": starts,
        "files": {key: filename for key, (filename, _) in products.items()},
        "attribution": ATTRIBUTION,
    }
    if dates := source_dates(raw, lod2_dates, osm_path, tree_path):
        manifest["sourceDates"] = dates
    out.mkdir(parents=True, exist_ok=True)
    for filename, data in products.values():
        (out / filename).write_bytes(data)
        print(f"{filename}: {len(data):,} bytes")
    data = (json.dumps(manifest, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode(
        "utf-8"
    )
    (out / "manifest.json").write_bytes(data)
    print(f"manifest.json: {len(data):,} bytes")
    print(
        f"{len(buildings):,} buildings, {len(trees) // 8:,} trees, {fallbacks:,} extruded buildings"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)
    command = subcommands.add_parser("build", help="build the Turnerschule world")
    command.add_argument("--raw", type=Path, required=True)
    command.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    build(args.raw, args.out)


if __name__ == "__main__":
    main()
