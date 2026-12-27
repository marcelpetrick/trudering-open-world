# SPDX-License-Identifier: GPL-3.0-or-later
import argparse
import json
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any, cast

from shapely import union_all
from shapely.geometry.base import BaseGeometry

from . import (
    CRS,
    EXTENT,
    GROUND_TILE_SIZE,
    RADIUS,
    STEP,
    E,
    N,
    area_bounds,
    circles,
    home_first,
    legacy_area,
    tile_origin,
)
from .appearance import (
    APPEARANCE_DEFAULTS,
    OSM_CREDIT,
    OSM_TABLE_FILENAME,
    building_keys,
    match_appearance,
    osm_table,
)
from .buildings import Building, Rings, collision, read_buildings
from .glb import compress, glb
from .house_fronts import facade_rows
from .landclass import landclass_png
from .order import order_street_life, places
from .osm import FOREST_EDGE, OsmElement, read_building_features, read_osm, spawn
from .rasters import GROUND_TILE_PX, Orthophoto, mosaic, terrain
from .roadgraph import build_graph
from .roadgraph import encode as encode_graph
from .roads import road_layers, roads_file
from .shapes import SHAPE_TABLE_FILENAME, gzip_bytes, shape_table
from .shops import FILENAME as SHOPS_FILENAME
from .shops import SOURCES as SHOP_SOURCES
from .shops import build_shops, report, update_world
from .signs import build_signs, encode, street_lines
from .source_dates import source_dates
from .species import assign_species
from .sports import FILENAME as SPORTS_FILENAME
from .sports import SportsGround, sports_file, sports_ground
from .street_ground import lift_streets, railings, without_decks
from .streetlife import clear_of_lanes, streetlife_layers
from .streetlife import encode as encode_streetlife
from .trees import fit_trees, read_trees
from .wildlife import update_world as update_wildlife
from .wildlife import wildlife_products
from .world_files import MANIFEST, file_checks, manifest_bytes, unpacked
from .yards import houses, school_life, yard_files, yard_middles, yards
from .yards import update_world as update_sports

# D-019: 50 MB keeps the GitHub Pages site far below its 1 GB and 100 GB/month limits.
WORLD_MAX_BYTES = 50_000_000
ALKIS_CREDIT = {
    "what": "ALKIS Tatsächliche Nutzung",
    "text": "Bayerische Vermessungsverwaltung, verändert",
    "licence": "CC BY 4.0",
    "url": "https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=tatsaechlichenutzung",
}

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
        "what": (
            "Roads, sidewalks, kerbs, street spawn points, tree placement and species, "
            "land-class mask, street names and sign positions, street life, "
            "the sports ground, and the lane and footpath graph"
        ),
        "text": "© OpenStreetMap contributors, available under the ODbL",
        "licence": "ODbL 1.0",
        "url": "https://www.openstreetmap.org/copyright",
    },
    OSM_CREDIT,
]


def check_world_size(size: int) -> None:
    if size >= WORLD_MAX_BYTES:
        raise ValueError(
            f"World output is {size:,} bytes. Keep it under {WORLD_MAX_BYTES:,} bytes."
        )


def street_signs(
    osm_path: Path, buildings: Sequence[Building], *, roadway: BaseGeometry | None = None
) -> tuple[int, bytes]:
    """Return the number of sign posts and the bytes of signs.json (posts and street lines)."""
    posts = build_signs(osm_path, [building.footprint for building in buildings], roadway=roadway)
    posts = home_first(posts, places)
    return len(posts), encode(posts, home_first(street_lines(osm_path), line_places))


def line_places(line: Mapping[str, Any]) -> Iterable[Sequence[float]]:
    return cast(Iterable[Sequence[float]], line["points"])


def footprint_place(building: Building) -> Iterable[Sequence[float]]:
    middle = building.footprint.centroid
    return [(middle.x - E, N - middle.y)]


def write_files(out: Path, files: Sequence[tuple[str, bytes]]) -> None:
    check_world_size(sum(len(content) for _, content in files))
    out.mkdir(parents=True, exist_ok=True)
    (out / "ground").mkdir(exist_ok=True)
    for filename, content in files:
        (out / filename).write_bytes(content)
        print(f"{filename}: {len(content):,} bytes")


def write_world(out: Path, manifest: dict[str, Any], files: Sequence[tuple[str, bytes]]) -> None:
    """Write the files, and the manifest with the size and the hash of each one."""
    manifest["fileChecks"] = file_checks(files)
    write_files(out, (*files, (MANIFEST, manifest_bytes(manifest))))


def write_shapes(tables: Path | None, shapes: Mapping[int, tuple[int, int]]) -> None:
    if tables is None:
        return
    tables.mkdir(parents=True, exist_ok=True)
    (tables / SHAPE_TABLE_FILENAME).write_bytes(shape_table(shapes))


def sports_products(
    ground: SportsGround, yard_plans: Sequence[SportsGround]
) -> dict[str, tuple[str, bytes]]:
    """The files of the sports ground and the school yards, by their key in the manifest."""
    surfaces = sports_file(ground)
    return ({"sports": (SPORTS_FILENAME, surfaces)} if surfaces else {}) | yard_files(yard_plans)


def sports_middles(ground: SportsGround, yard_plans: Sequence[SportsGround]) -> dict[str, Any]:
    """The places in the manifest near which the game loads these files."""
    return ({"sports": ground.middle()} if ground.surfaces else {}) | (
        {"yards": yard_middles(yard_plans)} if yard_plans else {}
    )


def build(raw: Path, out: Path, tables: Path | None = None) -> None:
    """Write the world into `out`, and into `tables` the products that the game does not read."""
    if out.resolve().is_relative_to(raw.resolve()):
        raise ValueError("Output must be outside the raw input directory")
    osm_path = raw / "osm.json"
    elements: list[OsmElement] = json.loads(osm_path.read_text(encoding="utf-8"))["elements"]
    ground = terrain(raw / "dgm1")
    bridges, concrete = lift_streets(ground, elements)
    photo = Orthophoto(*mosaic(raw / "dop40", 3, "int16", -1))
    lod2_dates: list[str | None] = []
    buildings = home_first(
        without_decks(read_buildings(raw / "lod2", tile_dates=lod2_dates), bridges), footprint_place
    )
    tree_path = raw / "trees" / "124028_baeume.gpkg"
    roads, forest = read_osm(osm_path)
    trees, tree_classes = read_trees(tree_path, forest)
    starts = spawn(roads, buildings, ground)
    keys = building_keys(buildings)
    walls: dict[int, list[Rings]] = {}
    model, fallbacks, shapes = glb(buildings, ground.base, photo, keys=keys, wall_rings=walls)
    eaves = {key: eave_cm for key, (eave_cm, _) in shapes.items()}
    appearance = match_appearance(buildings, read_building_features(osm_path), keys, eaves)
    tiles = dict(photo.tiles())
    facades = facade_rows(buildings, keys, walls, shapes, appearance, elements)
    alkis = raw / "alkis"
    use_alkis = alkis.is_dir()
    layers = road_layers(elements, alkis if use_alkis else None, concrete)
    roadway = layers.road
    roadside = union_all([layers.verge, layers.flat_verge, layers.paving, layers.walk_asphalt])
    trees, tree_classes, tree_stats = fit_trees(trees, tree_classes, roadway, roadside)
    sign_count, signs = street_signs(osm_path, buildings, roadway=roadway if use_alkis else None)
    # Species after the fit: a moved tree takes the mix of the verge it now stands on (REQ-040).
    tree_classes = assign_species(trees, forest, forest.buffer(FOREST_EDGE), roadway, elements)
    footprints = [building.footprint for building in buildings]
    car_x, _, car_z, _ = starts["car"]
    streetlife, signal_stops = streetlife_layers(
        osm_path,
        footprints,
        (car_x, car_z),
        crossing_paint=layers.paint,
        roadway=roadway,
        parking_area=layers.parking,
        parking_exclusions=layers.parking_exclusions,
    )
    # Walking links stay off the drawn vehicle asphalt except where they cross it.
    graph = build_graph(elements, footprints, roadway=roadway, signal_stops=signal_stops)
    # The traffic lanes exist only now; a parked car must not stand on one (REQ-018, REQ-026).
    streetlife["parkedCars"] = clear_of_lanes(
        cast(list[list[float]], streetlife["parkedCars"]), graph
    )
    streetlife["fences"] = [
        *cast(list[dict[str, Any]], streetlife["fences"]),
        *(railing for deck in bridges for railing in railings(deck)),
    ]
    ground_plan = sports_ground(elements)
    outlines = collision(buildings)
    yard_plans = yards(elements, houses(outlines))
    streetlife = school_life(order_street_life(streetlife), elements, ground_plan, yard_plans)
    products = {
        "terrain": ("terrain.bin.gz", gzip_bytes(ground.packed())),
        "ground": ("ground.webp", photo.webp()),
        "landclass": ("landclass.png", landclass_png(osm_path)),
        "buildings": ("buildings.glb.gz", gzip_bytes(compress(model))),
        "buildingAppearance": (OSM_TABLE_FILENAME, osm_table(appearance, facades)),
        "trees": ("trees.bin", trees),
        "treeClasses": ("tree-landclass.bin", tree_classes),
        "collision": ("collision.bin.gz", gzip_bytes(outlines)),
        "signs": ("signs.json", signs),
        "roadgraph": ("roadgraph.json", encode_graph(graph)),
        "roads": ("roads.bin.gz", gzip_bytes(roads_file(layers)[0])),
        "streetlife": ("streetlife.json", encode_streetlife(streetlife)),
    }
    products |= sports_products(ground_plan, yard_plans)
    player_x, _, player_z, _ = starts["player"]
    shops, shop_places, left_out = build_shops(
        elements, {key: unpacked(*products[key]) for key in SHOP_SOURCES}, (player_x, player_z)
    )
    products |= {"shops": (SHOPS_FILENAME, shops)} | wildlife_products(products)
    height, width = ground.grid.shape
    x_min, z_min, x_max, z_max = area_bounds()
    tile_x, tile_z = tile_origin()
    manifest = {
        "format": 2,
        "pipelineVersion": (Path(__file__).resolve().parents[1] / "VERSION")
        .read_text(encoding="utf-8")
        .strip(),
        "crs": CRS,
        "origin": {"e": E, "n": N, "h": ground.base},
        "radius": RADIUS,
        "extent": EXTENT,
        "counts": {
            "buildings": len(buildings),
            "trees": len(tree_classes),
            "signs": sign_count,
            "lanes": len(graph["lanes"]),
        },
        "terrain": {
            "width": width,
            "height": height,
            "step": STEP,
            "xMin": x_min,
            "zMin": z_min,
            "heightUnit": 0.01,
        },
        "spawn": starts,
        "files": {key: filename for key, (filename, _) in products.items()},
        "buildingAppearance": APPEARANCE_DEFAULTS,
        "groundTiles": {
            "size": GROUND_TILE_SIZE,
            "px": GROUND_TILE_PX,
            "xMin": tile_x,
            "zMin": tile_z,
            "files": list(tiles),
        },
        "attribution": [*ATTRIBUTION, ALKIS_CREDIT] if use_alkis else ATTRIBUTION,
    }
    manifest |= sports_middles(ground_plan, yard_plans)
    if not legacy_area():
        manifest["area"] = {"circles": circles()}
        manifest["bounds"] = {"xMin": x_min, "zMin": z_min, "xMax": x_max, "zMax": z_max}
    if dates := source_dates(raw, lod2_dates, osm_path, tree_path):
        manifest["sourceDates"] = dates
    write_world(out, manifest, (*products.values(), *tiles.items()))
    write_shapes(tables, shapes)
    print(
        f"{len(buildings):,} buildings, {len(tree_classes):,} trees, "
        f"{fallbacks:,} extruded buildings"
    )
    print(
        f"Tree trunks on the road: {tree_stats['before']} touching it and {tree_stats['near']} "
        f"within 0.5 m before, {tree_stats['after']} within 0.5 m after "
        f"({tree_stats['moved']} moved, {tree_stats['dropped']} dropped)"
    )
    print(
        f"{len(appearance):,} OSM matches, {len(buildings) - len(appearance):,} unmatched buildings"
    )
    print(report(shop_places, left_out))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)
    command = subcommands.add_parser("build", help="build the Turnerschule world")
    command.add_argument("--raw", type=Path, required=True)
    command.add_argument("--out", type=Path, required=True)
    command.add_argument(
        "--tables",
        type=Path,
        default=Path("data/build"),
        help="the folder for the products that the game does not read",
    )
    command = subcommands.add_parser("shops", help="build only shops.json for a built world")
    command.add_argument("--raw", type=Path, required=True)
    command.add_argument("--out", type=Path, required=True, help="the folder of the built world")
    command = subcommands.add_parser(
        "sports", help="build only the sports furniture, the school yards and the open gates"
    )
    command.add_argument("--raw", type=Path, required=True)
    command.add_argument("--out", type=Path, required=True, help="the folder of the built world")
    command = subcommands.add_parser("wildlife", help="build only the forest grid of the animals")
    command.add_argument("--out", type=Path, required=True, help="the folder of the built world")
    args = parser.parse_args()
    if args.command == "shops":
        print(update_world(args.raw, args.out))
    elif args.command == "sports":
        print(update_sports(args.raw, args.out))
    elif args.command == "wildlife":
        print(update_wildlife(args.out))
    else:
        build(args.raw, args.out, args.tables)


if __name__ == "__main__":
    main()
