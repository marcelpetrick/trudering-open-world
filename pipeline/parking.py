# SPDX-License-Identifier: GPL-3.0-or-later
"""Which sides of a street have parked cars, and how much road width they take (REQ-018, A-45).

The street-life builder places the parked cars from this rule, and the lane graph moves the
traffic lanes into the width that is left, so no traffic car drives through a parked one.
"""

from collections.abc import Mapping

from .roadwidth import lane_count, road_class

PARK_BANS = {"no", "no_parking", "no_stopping"}
# Inferred residential kerb parking needs at least this nominal road width.
PARK_MIN_ROAD_WIDTH = 4.1
# Road width one row of parallel parked cars takes: a 1.94 m body and a small gap.
PARK_STRIP = 2.0
# Width that must stay free for moving traffic: 2.0 m per lane, and at least 2.1 m for one lane.
FREE_PER_LANE = 2.0
FREE_ONE_LANE = 2.1
ROUNDABOUTS = {"roundabout", "circular"}
SIDES = ("right", "left")


def side_kind(tags: Mapping[str, str], side: str, width: float) -> str | None:
    """Return "bay" (beside the road), "kerb" (on the road) or None for one side of a way."""
    if (
        tags.get("area") == "yes"
        or tags.get("junction") in ROUNDABOUTS
        or any(
            tags.get(key) in PARK_BANS
            for scope in (side, "both")
            for key in (f"parking:{scope}", f"parking:{scope}:restriction", f"parking:lane:{scope}")
        )
    ):
        return None
    kind = tags.get(f"parking:{side}", tags.get("parking:both"))
    legacy = tags.get(f"parking:lane:{side}", tags.get("parking:lane:both"))
    if kind == "street_side":
        return "bay"
    if kind == "lane" or (kind is None and legacy == "parallel"):
        return "kerb"
    residential = road_class(tags.get("highway", "")) == "residential"
    return "kerb" if residential and width >= PARK_MIN_ROAD_WIDTH else None


def parking_sides(tags: Mapping[str, str], width: float, *, two_way: bool) -> dict[str, str]:
    """Map each side with parked cars to its kind, keeping enough width free for traffic.

    Kerb parking takes PARK_STRIP of road width per side. When only one side fits, a mapped
    side wins over an inferred one, and the right side wins a tie.
    """
    kinds = {side: kind for side in SIDES if (kind := side_kind(tags, side, width))}
    kerbs = [side for side in SIDES if kinds.get(side) == "kerb"]
    lanes = max(lane_count(tags.get("lanes")) or 0, 2 if two_way else 1)
    free = max(FREE_ONE_LANE, FREE_PER_LANE * lanes)
    fits = 0
    # The tolerance keeps exact limits such as 4.1 - 2.0 = 2.1 on the allowed side.
    while fits < len(kerbs) and width - (fits + 1) * PARK_STRIP >= free - 1e-9:
        fits += 1
    mapped = {
        side
        for side in kerbs
        if any(
            key in tags
            for key in (
                f"parking:{side}",
                "parking:both",
                f"parking:lane:{side}",
                "parking:lane:both",
            )
        )
    }
    keep = sorted(kerbs, key=lambda side: (side not in mapped, SIDES.index(side)))[:fits]
    return {side: kind for side, kind in kinds.items() if kind == "bay" or side in keep}


def parking_strips(tags: Mapping[str, str], width: float, *, two_way: bool) -> tuple[float, float]:
    """Return the road width (right, left) that parked cars take, in metres."""
    sides = parking_sides(tags, width, two_way=two_way)
    right, left = (PARK_STRIP if sides.get(side) == "kerb" else 0.0 for side in SIDES)
    return right, left
