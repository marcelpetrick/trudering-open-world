# SPDX-License-Identifier: GPL-3.0-or-later
import re
import unicodedata
import zlib

from PIL import ImageColor
from shapely import STRtree
from shapely.affinity import affine_transform

from . import E, N
from .shapes import gzip_json

MIN_OVERLAP = 0.6
MIN_STOREY_CM = 220
MAX_STOREY_CM = 450
LEVELS = 2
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


def seed(identifier):
    """Keep the original CRC seed when it can identify a building uniquely."""
    normalized = unicodedata.normalize("NFC", identifier).encode("utf-8")
    return zlib.crc32(normalized) & KEY_MASK


def building_keys(buildings):
    """Resolve hash collisions in ID order, preserving otherwise unique seeds."""
    keys = {identifier: seed(identifier) for identifier in sorted(b.identifier for b in buildings)}
    occupied = set(keys.values())
    seen = set()
    for identifier, key in keys.items():
        if key in seen:
            while key in occupied:
                key = (key + 1) & KEY_MASK
            keys[identifier] = key
            occupied.add(key)
        seen.add(key)
    return keys


def tag_text(value):
    return unicodedata.normalize("NFC", value.strip().casefold()) or None


def colour(value):
    """Accept opaque CSS colour names and RGB hex and emit a canonical sRGB triplet."""
    value = value.strip().lower()
    if not re.fullmatch(r"[a-z]+|#(?:[0-9a-f]{3}|[0-9a-f]{6})", value):
        return None
    try:
        red, green, blue = ImageColor.getrgb(value)
    except ValueError:
        return None
    return f"#{red:02x}{green:02x}{blue:02x}"


def levels(value):
    digits = value.strip()
    if re.fullmatch(r"[0-9]{1,15}", digits):
        return int(digits)
    return None


def storey_height_fits(levels, eave_cm):
    """A storey is 2.2 to 4.5 m high. Compare in whole centimetres, so the bounds are exact."""
    return levels is not None and MIN_STOREY_CM * levels <= eave_cm <= MAX_STOREY_CM * levels


def osm_row(tags, eave_cm):
    parsers = (tag_text, colour, levels, tag_text, colour, tag_text)
    row = [parse(tags.get(field, "")) for field, parse in zip(OSM_FIELDS, parsers, strict=True)]
    row[LEVELS] = row[LEVELS] if storey_height_fits(row[LEVELS], eave_cm) else None
    return tuple(row)


def iou_candidates(buildings, features, tree):
    for building in buildings:
        footprint = affine_transform(building.footprint, [1, 0, 0, -1, -E, N])
        for index in tree.query(footprint, predicate="intersects"):
            feature = features[index]
            intersection = footprint.intersection(feature.footprint).area
            union = footprint.area + feature.footprint.area - intersection
            yield intersection / union, intersection / footprint.area, building, index


def match_appearance(buildings, features, keys, eaves):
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
    rows = {}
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


def osm_table(rows):
    notice = {**OSM_CREDIT, "licenceUrl": OSM_LICENCE_URL}
    return gzip_json({"notice": notice, "fields": OSM_FIELDS, "rows": rows})
