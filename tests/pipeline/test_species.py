# SPDX-License-Identifier: GPL-3.0-or-later
import re
from collections import Counter
from pathlib import Path

import numpy as np
import pytest
from rasterio.warp import transform
from shapely import Polygon
from shapely.geometry import box

from pipeline import CRS, E, N
from pipeline.species import (
    CONIFERS,
    MIXES,
    SPECIES,
    TREE_FIELDS,
    assign_species,
    chance,
    choose,
    mapped_species,
    place_of,
)

ROOT = Path(__file__).resolve().parents[2]
WORLD = ROOT / "web/public/world/turnerschule"


def records(*trees):
    """Packed trees from (x m, z m, height m)."""
    rows = [(round(x * 10), round(z * 10), round(h * 100)) for x, z, h in trees]
    return np.array(rows, dtype=TREE_FIELDS).tobytes()


def node(x, z, **tags):
    [lon], [lat] = transform(CRS, "EPSG:4326", [E + x], [N - z])
    return {"type": "node", "lon": lon, "lat": lat, "tags": {"natural": "tree", **tags}}


def names(codes):
    return [SPECIES[code - 2] for code in codes]


def test_species_order_matches_the_client():
    source = (ROOT / "src/trees/variants.ts").read_text(encoding="utf-8")
    table = re.findall(r'name: "([^"]+)",\s+form: "\w+",\s+foliage: "(\w+)"', source)
    assert tuple(name for name, _ in table) == SPECIES
    assert {name for name, foliage in table if foliage == "conifer"} == CONIFERS


def test_mixes_name_known_species_and_never_a_bush():
    for mix in MIXES.values():
        assert set(mix) <= set(SPECIES) - {"bush"}
        assert all(weight > 0 for weight in mix.values())


def test_chance_is_stable_and_spread_evenly():
    values = np.array([chance(x, z) for x in range(-50, 50) for z in range(-50, 50)])
    assert chance(-472, 151) == chance(-472, 151)
    assert values.min() >= 0
    assert values.max() < 1
    share, _ = np.histogram(values, bins=10, range=(0, 1))
    assert share.min() > 850
    assert share.max() < 1150


@pytest.mark.parametrize(
    ("value", "conifer", "expected"),
    [
        (0, None, "oak"),
        (0.2499, None, "oak"),
        (0.25, None, "spruce"),
        (0.7499, None, "spruce"),
        (0.75, None, "lime"),
        (0.9999, None, "lime"),
        (0.9999, True, "spruce"),
        (0.4999, False, "oak"),
        (0.5, False, "lime"),
    ],
)
def test_choose_follows_the_weights(value, conifer, expected):
    assert choose({"oak": 1, "spruce": 2, "lime": 1}, value, conifer) == expected


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({}, (None, None)),
        ({"leaf_type": "needleleaved"}, (None, True)),
        ({"leaf_type": "broadleaved"}, (None, False)),
        ({"leaf_type": "mixed"}, (None, None)),
        ({"genus": "Betula"}, ("birch", False)),
        ({"species": "Tilia cordata", "genus": "Acer"}, ("lime", False)),
        ({"species": "Picea pungens"}, ("blue spruce", True)),
        ({"genus": "Picea"}, ("spruce", True)),
        ({"genus": "Ginkgo", "leaf_type": "broadleaved"}, (None, False)),
    ],
)
def test_mapped_species(tags, expected):
    assert mapped_species(tags) == expected


def test_place_order_and_the_height_limit_of_small_garden_trees():
    nowhere = {"forest": False, "edge": False, "street": False}
    assert place_of(8.99, **nowhere) == "small garden"
    assert place_of(9, **nowhere) == "garden"
    assert place_of(5, **{**nowhere, "street": True}) == "street"
    assert place_of(5, forest=False, edge=True, street=True) == "edge"
    assert place_of(5, forest=True, edge=True, street=True) == "forest"


def test_each_place_gets_its_own_mix():
    forest, edge = box(0, 0, 100, 100), box(-25, -25, 125, 125)
    road = box(-300, -60, 300, -50)
    spots = [(x / 2, z) for x in range(2, 198) for z in (20, 40, 60)]
    inside = assign_species(records(*[(x, z, 15) for x, z in spots]), forest, edge, road, [])
    assert set(names(inside)) == set(MIXES["forest"])
    border = assign_species(records(*[(x, z / -5, 15) for x, z in spots]), forest, edge, road, [])
    assert set(names(border)) == set(MIXES["edge"])
    # 3.9 m from the asphalt is a street tree, 4.1 m a garden tree.
    street = [(x - 200, -46.1, 15) for x, _ in spots]
    garden = [(x - 200, -45.9, 15) for x, _ in spots]
    assert set(names(assign_species(records(*street), forest, edge, road, []))) == set(
        MIXES["street"]
    )
    assert "fir" in names(assign_species(records(*garden), forest, edge, road, []))


def test_a_mapped_tree_within_three_metres_decides():
    nothing = Polygon()
    trees = records((10, 10, 15), (50, 10, 15), (90, 10, 15), (130, 10, 15))
    elements = [
        node(12.9, 10, genus="Aesculus"),
        node(53.1, 10, genus="Aesculus"),
        node(90, 11, leaf_type="needleleaved"),
        node(130, 10.5, height="12"),
        {"type": "way", "tags": {"natural": "tree"}},
        {"type": "node", "lon": 0, "lat": 0},
    ]
    plain = names(assign_species(trees, nothing, nothing, nothing, []))
    mapped = names(assign_species(trees, nothing, nothing, nothing, elements))
    assert mapped[0] == "chestnut"
    assert mapped[1] == plain[1]
    assert mapped[2] in CONIFERS
    assert mapped[3] == plain[3]


def test_the_shipped_world_mixes_needle_and_broadleaf_trees_everywhere():
    trees = np.fromfile(WORLD / "trees.bin", dtype=TREE_FIELDS)
    species = np.array(names((WORLD / "tree-landclass.bin").read_bytes()))
    assert len(species) == len(trees)
    needle = np.isin(species, list(CONIFERS))
    distance = np.hypot(trees["x"], trees["z"]) / 10
    assert 0.15 <= needle[distance <= 300].mean() <= 0.35
    near = Counter(species[distance <= 150])
    assert len(set(near) & CONIFERS) >= 3
    assert len(set(near) - CONIFERS) >= 5
    assert "bush" not in near
