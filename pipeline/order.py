# SPDX-License-Identifier: GPL-3.0-or-later
"""Keep the numbers of the objects in the first circles when a circle joins (REQ-069)."""

from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from . import home_first

# These lists hold node numbers, not places.
WITHOUT_PLACE = {"signalNodes", "signalApproaches"}


def places(item: Any) -> Iterable[Sequence[float]]:
    """The points of a record of streetlife.json or signs.json."""
    if isinstance(item, Mapping):
        return item["p"] if "p" in item else [(item["x"], item["z"])]
    return [item[:2]]


def order_street_life(document: Mapping[str, Any]) -> dict[str, Any]:
    return {
        key: value if key in WITHOUT_PLACE else home_first(value, places)
        for key, value in document.items()
    }
