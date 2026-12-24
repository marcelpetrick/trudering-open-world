# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-067, REQ-069: the ground follows a street over its bridge, and survey pits are filled."""

import gzip
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Point, box
from test_build import E, N, raster, run_pipeline, way
from test_build import raw as raw  # noqa: PLC0414 - the fixture of the small world

from pipeline import roads, street_ground
from pipeline.rasters import Terrain
from pipeline.roads import Ground, SurfaceHeight, decode, read_ways
from pipeline.street_ground import Deck, bridge_ways, decks, fill_pits, level, railings


def valley():
    """Flat ground at 7 m with a cutting of 1 m between x = -20 and x = 20, on a 2 m grid."""
    x = np.arange(-60, 61, 2)
    heights = np.where(np.abs(x) <= 20, 100, 700) + np.where(x > 20, 40, 0)
    return Terrain(0, np.tile(heights, (61, 1)).astype("<i2"), -60, -60)


def bridge_elements():
    street = {"highway": "tertiary", "lanes": "2", "bridge": "yes"}
    return [
        way([(-24, 0), (24, 0)], **street) | {"id": 1, "nodes": [1, 2]},
        way([(-24, 4), (24, 4.5)], highway="path", bridge="yes", footway="sidewalk")
        | {"id": 2, "nodes": [3, 4]},
        # A bridge for walkers alone, a street without a bridge, and a street far outside.
        way([(-24, 30), (24, 30)], highway="footway", bridge="yes") | {"id": 3, "nodes": [5, 6]},
        way([(-60, 0), (-24, 0)], highway="tertiary") | {"id": 4, "nodes": [7, 1]},
        way([(9000, 0), (9050, 0)], **street) | {"id": 5, "nodes": [8, 9]},
        way([(-24, 50), (24, 50)], **(street | {"bridge": "no"})) | {"id": 6, "nodes": [10, 11]},
        {"type": "node", "id": 7, "lat": 48.1, "lon": 11.7, "tags": {"bridge": "yes"}},
    ]


def test_a_deck_is_as_wide_as_the_street_and_its_sidewalks_and_lands_on_firm_ground():
    [deck] = decks(bridge_elements())
    assert deck.ways == {1, 2}
    # 4 m beyond both ends of the bridge.
    assert np.array(deck.line.coords) == pytest.approx(np.array([(-28, 0), (28, 0)]), abs=0.01)
    # The sidewalk on the north side is 1.8 m wide and at most 4.5 m from the middle.
    assert deck.half == pytest.approx(4.5 + 0.9, abs=0.01)
    [alone] = decks(bridge_elements()[:1])
    assert (alone.ways, alone.half) == ({1}, 3)


def test_only_the_ways_of_a_street_bridge_are_drawn():
    assert bridge_ways(bridge_elements()) == {1, 2}
    ways = read_ways(bridge_elements(), box(-60, -60, 60, 60))
    assert [item.id for item in ways] == [1, 2, 4, 6]


def test_the_street_keeps_its_width_where_the_survey_area_ends_at_the_bridge(monkeypatch):
    """The street area of the survey has a gap at a bridge: there it belongs to the railway."""
    survey = shapely.union_all([box(-70, -6, -18, 6), box(18, -6, 70, 6)])
    monkeypatch.setattr(roads, "read_parcels", lambda *_, **__: survey)
    street = {"highway": "tertiary", "lanes": "2"}
    walk = {"highway": "path", "footway": "sidewalk"}
    elements = [
        way([(-60, 0), (-24, 0)], **street) | {"id": 1, "nodes": [1, 2]},
        way([(-24, 0), (24, 0)], bridge="yes", **street) | {"id": 2, "nodes": [2, 3]},
        way([(24, 0), (60, 0)], **street) | {"id": 3, "nodes": [3, 4]},
        way([(-24, 4.5), (24, 4.5)], bridge="yes", **walk) | {"id": 4, "nodes": [5, 6]},
        way([(-24, -4.5), (24, -4.5)], bridge="yes", **walk) | {"id": 5, "nodes": [7, 8]},
    ]
    layers = roads.road_layers(elements, Path("alkis"))
    widths = [
        layers.road.intersection(LineString([(x, -9), (x, 9)])).length for x in range(-30, 31)
    ]
    assert min(widths) > 6
    assert max(widths) - min(widths) < 0.05


def test_the_ground_follows_the_line_between_the_two_ends_with_steep_walls():
    ground = valley()
    before = ground.grid.copy()
    deck = Deck(LineString([(-28, 0), (28, 0)]), 5.4, frozenset({1}))
    walls = level(ground, deck)
    heights = Ground.of(ground)
    x = np.linspace(-28, 28, 57)
    # The street climbs evenly from 7.00 m to 7.40 m, over its whole width.
    for z in (-6.4, -3, 0, 5.4, 6.4):
        assert heights.heights(x, np.full(57, z)) == pytest.approx(7.2 + x / 140, abs=0.006)
    # One cell beside it the ground of the cutting is as it was.
    changed = np.argwhere(ground.grid != before) * 2 - 60
    assert (changed.min(axis=0).tolist(), changed.max(axis=0).tolist()) == ([-8, -26], [8, 26])
    assert heights.heights([0, 0], [10, -10]).tolist() == [1, 1]
    # The walls and the top beside the street are concrete, the flat ends are not.
    assert walls.bounds == (-22, -10, 22, 10)
    assert walls.contains(Point(0, 9))
    assert not walls.intersects(Point(26, 0))


def test_a_deck_on_the_edge_of_the_grid_changes_only_what_is_there():
    ground = valley()
    level(ground, Deck(LineString([(0, -90), (0, -50)]), 3, frozenset({1})))
    assert ground.grid.shape == (61, 61)


def test_a_deck_on_level_ground_has_no_walls():
    ground = Terrain(0, np.full((61, 61), 300, "<i2"), -60, -60)
    assert level(ground, Deck(LineString([(-28, 0), (28, 0)]), 3, frozenset({1}))).is_empty
    assert (ground.grid == 300).all()


def test_a_railing_stands_on_both_sides_outside_the_sidewalks():
    deck = Deck(LineString([(-28, 0), (28, 0)]), 5.4, frozenset({1}))
    assert railings(deck) == [
        {"p": [[-28.0, 5.7], [28.0, 5.7]], "h": 1.1, "look": "mesh", "rail": True},
        {"p": [[-28.0, -5.7], [28.0, -5.7]], "h": 1.1, "look": "mesh", "rail": True},
    ]


def test_only_the_surveyed_deck_of_a_street_bridge_gives_way_to_the_street():
    deck = Deck(LineString([(-28, 0), (28, 0)]), 5.4, frozenset({1}))

    def house(function, north):
        return SimpleNamespace(
            function=function, footprint=box(E - 20, N + north - 4, E + 20, N + north + 4)
        )

    bridge, other, home = house("53001_1800", 1), house("53001_1800", 40), house("31001_1000", 1)
    assert street_ground.without_decks([bridge, other, home], [deck]) == [other, home]
    assert street_ground.without_decks([bridge, home], []) == [bridge, home]


def test_a_pit_of_the_survey_is_filled_to_the_ground_around_it():
    grid = np.tile(np.arange(400, 461), (61, 1)).astype("<i2")
    whole = grid.copy()
    grid[29:32, 29:32] = 300
    ground = Terrain(0, grid, -60, -60)
    fill_pits(ground, ((0, 0, 5),))
    assert np.abs(ground.grid - whole).max() <= 1
    # A pit outside the grid of a smaller world changes nothing.
    fill_pits(ground, ((500, 0, 5),))
    assert np.abs(ground.grid - whole).max() <= 1


def test_the_world_ships_the_street_on_its_bridge(raw, tmp_path, monkeypatch):
    """A cutting below a bridge: the ground, the drawn street, the railings and no deck building."""
    # 1 m pixels: the cutting runs from x = -10 to x = 10.
    pixels = np.full((2400, 2400), 530.0)
    pixels[:, 1190:1210] = 524
    raster(raw / "dgm1" / "tile.tif", [pixels], "float32", size=2400, res=1)
    osm = json.loads((raw / "osm.json").read_text(encoding="utf-8"))
    osm["elements"] += [
        way([(-60, 60), (-14, 60)], highway="tertiary", lanes="2") | {"id": 11, "nodes": [1, 2]},
        way([(-14, 60), (14, 60)], highway="tertiary", lanes="2", bridge="yes")
        | {"id": 12, "nodes": [2, 3]},
        way([(14, 60), (60, 60)], highway="tertiary", lanes="2") | {"id": 13, "nodes": [3, 4]},
    ]
    (raw / "osm.json").write_text(json.dumps(osm), encoding="utf-8")
    out = tmp_path / "world"
    monkeypatch.setattr(sys, "argv", ["pipeline", "build", "--raw", str(raw), "--out", str(out)])
    run_pipeline(monkeypatch)
    manifest = json.loads((out / "manifest.json").read_bytes())
    size = manifest["terrain"]
    grid = np.frombuffer(gzip.decompress((out / "terrain.bin.gz").read_bytes()), "<i2")
    ground = Ground(
        grid.reshape(size["height"], size["width"]), size["xMin"], size["zMin"], size["step"]
    )
    street = ground.heights(np.arange(-14, 15), np.full(29, -60.0))
    assert street == pytest.approx(np.full(29, 6.0))
    assert ground.heights([0], [-40]).tolist() == [0]
    _, meshes, _ = decode(gzip.decompress((out / "roads.bin.gz").read_bytes()))
    asphalt, concrete = (
        SurfaceHeight([mesh for mesh in meshes if mesh.material == material], ground)
        for material in ("asphalt", "concrete")
    )
    # The street and the bare top beside it lie 3 cm above the ground, and the wall goes down.
    assert (asphalt.height(0, -60), concrete.height(0, -60)) == (pytest.approx(6.03), None)
    assert (asphalt.height(0, -56.5), concrete.height(0, -56.5)) == (None, pytest.approx(6.03))
    assert concrete.height(0, -55) == pytest.approx(3.03)
    assert concrete.height(0, -53.5) is None
    fences = json.loads((out / "streetlife.json").read_bytes())["fences"]
    assert [fence["p"] for fence in fences] == [
        [[-18.0, -56.7], [18.0, -56.7]],
        [[-18.0, -63.3], [18.0, -63.3]],
    ]
