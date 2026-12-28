# SPDX-License-Identifier: GPL-3.0-or-later
import re
import unicodedata
import zlib
from collections.abc import Iterable, Iterator, Mapping, Sequence
from typing import TYPE_CHECKING, cast

from PIL import ImageColor
from shapely import STRtree
from shapely.affinity import affine_transform

from . import E, N
from .buildings import Building
from .shapes import gzip_json

if TYPE_CHECKING:
    # osm.py imports this module, so the feature type is only imported for type checks.
    from .osm import BuildingFeature

MIN_OVERLAP = 0.6
MIN_STOREY_CM = 220
MAX_STOREY_CM = 450
LEVELS = 2
# The saturation from which a purple wall is loud, and the one it gets then.
MAX_PURPLE = 0.25
QUIET_PURPLE = 0.1
KEY_MASK = (1 << 24) - 1
OSM_FIELDS = (
    "building",
    "building:colour",
    "building:levels",
    "building:material",
    "roof:colour",
    "roof:material",
)
OSM_TABLE_FILENAME = "building-appearance-osm.json.gz"
OSM_CREDIT = {
    "what": "Building appearance tags",
    "text": "© OpenStreetMap contributors, available under the ODbL",
    "licence": "ODbL 1.0",
    "url": "https://www.openstreetmap.org/copyright",
    "data": OSM_TABLE_FILENAME,
}
OSM_LICENCE_URL = "https://opendatacommons.org/licenses/odbl/1-0/"
# Parsed OSM_FIELDS: building, wall colour, levels, wall material, roof colour, roof material.
OsmRow = tuple[str | None, str | None, int | None, str | None, str | None, str | None]

PROFILES = {
    "generic": {
        "wallColour": "#e4d8c6",
        "wallMaterial": "plaster",
        "roofColour": "#808080",
        "roofMaterial": "roof_tiles",
    },
    "residential": {
        "wallColour": "#ebdfcb",
        "wallMaterial": "plaster",
        "roofColour": "#935f50",
        "roofMaterial": "roof_tiles",
    },
    "commercial": {
        "wallColour": "#cbc7bf",
        "wallMaterial": "concrete",
        "roofColour": "#72777b",
        "roofMaterial": "metal",
    },
    "outbuilding": {
        "wallColour": "#c0ad96",
        "wallMaterial": "wood",
        "roofColour": "#726259",
        "roofMaterial": "metal",
    },
}
PROFILE_TYPES = {
    "residential": (
        "apartments",
        "detached",
        "house",
        "residential",
        "semidetached_house",
        "terrace",
    ),
    "commercial": ("commercial", "industrial", "office", "retail", "warehouse"),
    "outbuilding": ("allotment_house", "carport", "garage", "garages", "shed"),
}
APPEARANCE_DEFAULTS = {
    "profiles": PROFILES,
    "profileByType": {kind: name for name, types in PROFILE_TYPES.items() for kind in types},
}


def seed(identifier: str) -> int:
    """Keep the original CRC seed when it can identify a building uniquely."""
    normalized = unicodedata.normalize("NFC", identifier).encode("utf-8")
    return zlib.crc32(normalized) & KEY_MASK


def building_keys(buildings: Iterable[Building]) -> dict[str, int]:
    """Resolve hash collisions in ID order, preserving otherwise unique seeds."""
    keys = {identifier: seed(identifier) for identifier in sorted(b.identifier for b in buildings)}
    occupied = set(keys.values())
    seen = set()
    for identifier, seeded in keys.items():
        key = seeded
        if key in seen:
            while key in occupied:
                key = (key + 1) & KEY_MASK
            keys[identifier] = key
            occupied.add(key)
        seen.add(key)
    return keys


def tag_text(value: str) -> str | None:
    return unicodedata.normalize("NFC", value.strip().casefold()) or None


def colour(value: str) -> str | None:
    """Accept opaque CSS colour names and RGB hex and emit a canonical sRGB triplet."""
    value = value.strip().lower()
    if not re.fullmatch(r"[a-z]+|#(?:[0-9a-f]{3}|[0-9a-f]{6})", value):
        return None
    try:
        # The pattern above admits no alpha, so the colour has three channels.
        red, green, blue = ImageColor.getrgb(value)[:3]
    except ValueError:
        return None
    return f"#{red:02x}{green:02x}{blue:02x}"


def natural_tone(wall: str) -> str:
    """Take most of the colour out of a violet or pink wall; every other colour stays as it is.

    Nobody paints a house bright purple: such a tag is a slip in the map. The hues are those from
    270 to 330 degrees, where green is the least channel and red and blue are close to each other.
    """
    red, green, blue = (int(wall[at : at + 2], 16) for at in (1, 3, 5))
    high = max(red, blue)
    purple = 2 * (min(red, blue) - green) >= high - green
    if not purple or high - green <= MAX_PURPLE * high:
        return wall
    keep = QUIET_PURPLE * high / (high - green)
    red, green, blue = (round(high - (high - part) * keep) for part in (red, green, blue))
    return f"#{red:02x}{green:02x}{blue:02x}"


def levels(value: str) -> int | None:
    digits = value.strip()
    if re.fullmatch(r"[0-9]{1,15}", digits):
        return int(digits)
    return None


def storey_height_fits(levels: int | None, eave_cm: float) -> bool:
    """A storey is 2.2 to 4.5 m high. Compare in whole centimetres, so the bounds are exact."""
    return levels is not None and MIN_STOREY_CM * levels <= eave_cm <= MAX_STOREY_CM * levels


def osm_row(tags: Mapping[str, str], eave_cm: float) -> OsmRow:
    parsers = (tag_text, colour, levels, tag_text, colour, tag_text)
    row = [parse(tags.get(field, "")) for field, parse in zip(OSM_FIELDS, parsers, strict=True)]
    # The parsers return the OsmRow field types in order; LEVELS holds the levels result.
    fits = storey_height_fits(cast(int | None, row[LEVELS]), eave_cm)
    row[LEVELS] = row[LEVELS] if fits else None
    return cast(OsmRow, tuple(row))


def iou_candidates(
    buildings: Iterable[Building], features: Sequence[BuildingFeature], tree: STRtree
) -> Iterator[tuple[float, float, Building, int]]:
    for building in buildings:
        footprint = affine_transform(building.footprint, [1, 0, 0, -1, -E, N])
        for index in tree.query(footprint, predicate="intersects"):
            feature = features[index]
            intersection = footprint.intersection(feature.footprint).area
            union = footprint.area + feature.footprint.area - intersection
            yield intersection / union, intersection / footprint.area, building, index


def match_appearance(
    buildings: Iterable[Building],
    features: Sequence[BuildingFeature],
    keys: Mapping[str, int],
    eaves: Mapping[int, int],
) -> dict[int, OsmRow]:
    """Give each OSM footprint to the LoD2 building it overlaps best, then to the parts it holds.

    Pass 1 matches pairs with an intersection-over-union of at least 0.6, best pair first, and
    consumes both footprints. Pass 2 gives each still unmatched building the row of the unconsumed
    footprint that holds at least 60 % of it (terraces and semis that LoD2 splits into parts).
    """
    tree = STRtree([feature.footprint for feature in features])
    pairs = [
        (-iou, -inside, building.identifier, features[index].identifier, index)
        for iou, inside, building, index in iou_candidates(buildings, features, tree)
    ]
    rows: dict[int, OsmRow] = {}
    used = set()
    for neg_iou, _, building, feature_id, index in sorted(pairs, key=lambda p: (p[0], *p[2:])):
        key = keys[building]
        if -neg_iou >= MIN_OVERLAP and key not in rows and feature_id not in used:
            rows[key] = osm_row(features[index].tags, eaves[key])
            used.add(feature_id)
    for _, neg_inside, building, feature_id, index in sorted(pairs, key=lambda p: p[1:]):
        key = keys[building]
        if -neg_inside >= MIN_OVERLAP and key not in rows and feature_id not in used:
            rows[key] = osm_row(features[index].tags, eaves[key])
    return dict(sorted(rows.items()))


def osm_table(rows: Mapping[int, OsmRow], facades: Mapping[int, object] | None = None) -> bytes:
    notice = {**OSM_CREDIT, "licenceUrl": OSM_LICENCE_URL}
    table: dict[str, object] = {"notice": notice, "fields": OSM_FIELDS, "rows": rows}
    if facades is not None:
        table["facades"] = facades
    return gzip_json(table)


WALL_PALETTES = {
    "plaster": (
        "#f0ece3",
        "#f0e2c7",
        "#efe0a5",
        "#dbb479",
        "#d0ccc4",
        "#e7ae9b",
        "#c2cfb2",
        "#b9ccd7",
    ),
    "brick": ("#b98169", "#b98169", "#bb7559", "#a76b53"),
    "clinker": ("#8d5749", "#965a45", "#a4775e", "#8a594e"),
    "wood": ("#8e7257", "#a08870", "#b09170", "#876951"),
    "concrete": ("#d0ccc4", "#b9b4a9", "#c8c0b3", "#a9a7a0"),
}
WALL_ALIASES: dict[str | None, str] = {
    "render": "plaster",
    "stucco": "plaster",
    "timber": "wood",
    "clinker_brick": "clinker",
}
ROOF_ALIASES: dict[str | None, str] = {
    "tile": "roof_tiles",
    "tiles": "roof_tiles",
    "clay_tiles": "roof_tiles",
    "tin": "metal",
}
SHED_FUNCTIONS = {"31001_2461", "31001_2463", "31001_2502"}
GARAGE_FUNCTIONS = {"31001_2463", "31001_2502"}
PUBLIC_TYPES = {"school", "kindergarten", "sports_hall", "public", "university"}


def facade_style(
    key: int, function: str, height: float, tags: OsmRow | None
) -> tuple[str, str, str, bool, bool]:
    kind, tagged_colour, _, wall, _, roof = tags or (None,) * 6
    garage = kind in {"garage", "garages"} or function in GARAGE_FUNCTIONS
    utility = garage or kind in PROFILE_TYPES["outbuilding"] or function in SHED_FUNCTIONS
    utility |= kind in {None, "yes"} and height < 3.2 and function != "31001_1000"
    public = kind in PUBLIC_TYPES or function.startswith("31001_30")
    commercial = kind in PROFILE_TYPES["commercial"] or function == "31001_2000"
    block = kind in {"apartments", "residential"} or height >= 10
    fallback = "plaster"
    if utility:
        fallback = ("wood", "concrete")[key % 2]
    elif public or commercial:
        fallback = ("concrete", "brick")[key % 2]
    elif (block or kind == "terrace") and key % 4:
        fallback = ("brick", "clinker", "plaster")[(key % 4) - 1]
    elif kind in {None, "yes"} and key % 13 == 7:
        fallback = "brick"

    wall = WALL_ALIASES.get(wall, wall)
    material = wall if wall in WALL_PALETTES else fallback
    palette = WALL_PALETTES[material]
    roof = ROOF_ALIASES.get(roof, roof)
    if roof not in {"roof_tiles", "metal", "slate"}:
        roof = "metal" if utility or ((commercial or public) and key % 2 == 0) else "roof_tiles"
    return (
        material,
        natural_tone(tagged_colour) if tagged_colour else palette[key % len(palette)],
        roof,
        garage,
        block and key % 3 == 2,
    )
