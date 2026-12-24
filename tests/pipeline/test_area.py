# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-049, REQ-069. Exercise the area through the world builders and the shipped manifest."""

import io
import json

import numpy as np
import pytest
from PIL import Image
from rasterio.transform import from_origin
from test_build import E, N, way

from pipeline import rasters
from pipeline.landclass import landclass
from pipeline.roadgraph import build_graph
from pipeline.roads import road_layers
from pipeline.signs import street_lines
from pipeline.streetlife import build_streetlife


def streets():
    return [
        way([(-30, 0), (30, 0)], highway="residential", name="Start") | {"id": 1, "nodes": [1, 2]},
        way([(-2600, -474), (-2400, -474)], highway="residential", name="West")
        | {"id": 2, "nodes": [3, 4]},
        way([(1040, 0), (1080, 0)], highway="residential", name="Outside")
        | {"id": 3, "nodes": [5, 6]},
    ]


def test_roads_and_lane_graph_reach_the_second_circle():
    elements = streets()
    layers = road_layers(elements)
    assert layers.road.bounds == pytest.approx((-2456, -2.7, 30, 476.7))
    graph = build_graph(elements)
    nodes = dict(
        zip(
            graph["nodes"]["id"],
            zip(graph["nodes"]["xz"][::2], graph["nodes"]["xz"][1::2], strict=True),
            strict=True,
        )
    )
    assert nodes == {-1: (-24560, 4740), 1: (-300, 0), 2: (300, 0), 4: (-24000, 4740)}
    assert min(x for lane in graph["lanes"] for x in lane["p"][::2]) >= -24560


def test_named_streets_and_landclasses_are_clipped(tmp_path):
    osm = tmp_path / "osm.json"
    osm.write_text(json.dumps({"elements": streets()}), encoding="utf-8")
    assert street_lines(osm) == [
        {"name": "Start", "points": [[-30, 0], [30, 0]]},
        {"name": "West", "points": [[-2481, 474], [-2400, 474]]},
    ]
    mask = landclass(osm)
    assert mask.shape == (3442, 4424)
    assert [
        int(mask[z + 1868, x + 3324]) for x, z in [(0, 0), (-2420, 474), (-2490, 474), (1050, 0)]
    ] == [3, 3, 0, 0]


def test_street_life_keeps_mapped_objects_in_each_circle(tmp_path):
    osm = tmp_path / "osm.json"
    elements = []
    for x, y in [(0, 0), (-1456, -474), (-2400, 900), (-2400, -900)]:
        position = way([(x, y)])["geometry"][0]
        elements.append({"type": "node", "tags": {"amenity": "bench"}, **position})
    osm.write_text(json.dumps({"elements": elements}), encoding="utf-8")
    assert build_streetlife(osm, [], (0, 0))["benches"] == [
        [0, 0],
        [-1456, 474],
        [-2400, -900],
    ]


def test_overview_uses_the_rectangular_bounds(monkeypatch):
    photo = rasters.Orthophoto(np.zeros((3, 1, 1)), from_origin(E, N, 1, 1))
    inputs = []

    def pixels(bounds, size):
        inputs.append((bounds, size))
        return np.zeros((3, size[1], size[0]), dtype="uint8")

    monkeypatch.setattr(photo, "_ground_pixels", pixels)
    with Image.open(io.BytesIO(photo.webp())) as image:
        assert image.size == (4096, 3187)
    assert inputs == [((697282, 5330700, 701706, 5334142), (4096, 3187))]


def test_walk_links_do_not_snap_across_an_exterior_gap():
    from shapely.geometry import MultiPolygon, box

    from pipeline.roadgraph import walk_document

    disjoint = MultiPolygon([box(-60, -10, -1, 10), box(1, -10, 60, 10)])
    paths = [([(-60, 0), (-1, 0)], 0), ([(1, 0), (60, 0)], 0)]
    assert walk_document(paths, area=disjoint) == {
        "xz": [-600, 0, -10, 0, 10, 0, 600, 0],
        "e": [0, 1, 0, 2, 3, 0],
    }


def test_one_way_and_footpath_keep_two_separate_runs_in_travel_order():
    element = way([(150, -990), (-2500, -990)], highway="residential", oneway="yes")
    element.update(id=7, nodes=[6, 7])
    lanes = build_graph([element])["lanes"]
    assert [lane["p"] for lane in lanes] == [
        [1407, 9900, -1407, 9900],
        [-5994, 9900, -23126, 9900],
    ]
    assert [lane["next"] for lane in lanes] == [[], []]
    assert build_graph([element | {"nodes": [6]}])["lanes"] == []
    element["tags"] = {"highway": "footway"}
    assert build_graph([element])["walk"] == {
        "xz": [-23126, 9900, -5994, 9900, -1407, 9900, 1407, 9900],
        "e": [0, 1, 0, 2, 3, 0],
    }


def test_rasters_allow_missing_corners_and_reject_missing_playable_pixels(monkeypatch):
    import pipeline

    monkeypatch.setattr(pipeline, "CIRCLES", ((0, 0, 1), (-4, 0, 1)))
    # Six one-metre cells per row. The second row is centred south of both disks.
    nodata = -1
    source = np.full((1, 2, 6), 125, dtype="int16")
    source[0, 1, 0] = nodata
    bounds = (E - 5, N - 2, E + 1, N)
    transform = from_origin(E - 5, N, 1, 1)
    photo = rasters.Orthophoto(source, transform)
    assert photo._ground_pixels(bounds, (6, 2))[0].tolist() == [
        [125, 125, 125, 125, 125, 125],
        [110, 125, 125, 125, 125, 125],
    ]
    source[0, 0, 0] = nodata
    with pytest.raises(ValueError, match="do not cover"):
        photo._ground_pixels(bounds, (6, 2))


def test_bounds_snap_outward_and_area_excludes_space_between_disjoint_circles(monkeypatch):
    import pipeline

    monkeypatch.setattr(pipeline, "CIRCLES", ((0, 0, 9), (-31, 5, 6)))
    assert pipeline.area_bounds() == (-138, -110, 110, 112)
    assert pipeline.projected_bounds() == (E - 138, N - 112, E + 110, N + 110)
    assert [pipeline.inside_area(x, z) for x, z in [(9, 0), (-31, 11), (-17, 3)]] == [
        True,
        True,
        False,
    ]
