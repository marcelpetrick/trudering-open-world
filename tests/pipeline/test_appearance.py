# SPDX-License-Identifier: GPL-3.0-or-later
import json
from types import SimpleNamespace

import numpy as np
import pytest
from rasterio.transform import from_origin
from shapely.geometry import box
from test_build import way
from test_building_details import PHOTO, attribute, house, unpack

from pipeline import E, N, appearance
from pipeline.appearance import building_keys, match_appearance, osm_row
from pipeline.details import ROOF_FALLBACK, building_roof_color
from pipeline.glb import glb
from pipeline.osm import BuildingFeature, read_building_features
from pipeline.rasters import Orthophoto


def lod(identifier, left, right, y=0, top=10):
    return SimpleNamespace(
        identifier=identifier, footprint=box(E + left, N - y - top, E + right, N - y)
    )


def osm(identifier, left, right, kind, y=0):
    return BuildingFeature(("way", identifier), box(left, y, right, y + 10), {"building": kind})


def only(kind, levels=None):
    return (kind, None, levels, None, None, None)


def test_building_keys_keep_unique_seeds_and_resolve_collisions(monkeypatch):
    hashes = {"École": 0xFFFFFF, "🏠": 0xFFFFFF, "学校": 0xFFFFFF, "garage": 0}
    monkeypatch.setattr(appearance, "seed", hashes.__getitem__)
    buildings = [SimpleNamespace(identifier=name) for name in hashes]
    expected = {"garage": 0, "École": 0xFFFFFF, "学校": 1, "🏠": 2}
    assert building_keys(buildings) == expected
    assert building_keys(reversed(buildings)) == expected


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({}, (None, None, None, None, None, None)),
        (
            {
                "building": " APARTMENTS ",
                "building:colour": "#AB02CD",
                "building:levels": " 02 ",
                "building:material": " BE\u0301TON 石 🧱 ",
                "roof:colour": " RebeccaPurple ",
                "roof:material": " STRAßE ",
            },
            ("apartments", "#ab02cd", 2, "béton 石 🧱", "#663399", "strasse"),
        ),
        (
            {"building:colour": "notacolour", "building:levels": "-1", "roof:colour": "#f0xx"},
            (None, None, None, None, None, None),
        ),
        (
            {"building:colour": "#ff000080", "building:levels": "2.5", "roof:colour": "#BAD"},
            (None, None, None, None, "#bbaadd", None),
        ),
    ],
)
def test_osm_rows_keep_only_validated_values(tags, expected):
    assert osm_row(tags, 500) == expected


@pytest.mark.parametrize(
    ("levels", "eave_cm", "kept"),
    [
        ("2", 440, True),
        ("2", 439, False),
        ("2", 900, True),
        ("2", 901, False),
        ("1", 220, True),
        ("1", 450, True),
        ("1", 648, False),
        ("3", 660, True),
        ("3", 659, False),
        ("0", 500, False),
    ],
)
def test_levels_need_a_storey_height_between_2_2_and_4_5_metres(levels, eave_cm, kept):
    row = osm_row({"building:levels": levels}, eave_cm)
    assert row[2] == (int(levels) if kept else None)


def test_extracts_only_polygonal_osm_buildings(tmp_path):
    outer = [(0, 0), (12, 0), (12, 10), (0, 10), (0, 0)]
    inner = [(4, 4), (6, 4), (6, 6), (4, 6), (4, 4)]
    bowtie = [(20, 0), (24, 4), (24, 0), (20, 4), (20, 0)]
    relation = {
        "id": 8,
        "type": "relation",
        "tags": {"type": "multipolygon", "building": "school"},
        "members": [
            {"type": "way", "ref": 8, "role": "outer"},
            {"type": "way", "ref": 9, "role": "inner", "geometry": way(inner)["geometry"]},
        ],
    }
    data = [
        dict(way(outer), id=8),
        relation,
        dict(way(inner, building="no"), id=9),
        dict(way(bowtie, building="shed"), id=10),
        dict(way(outer[:4], building="house"), id=11),
        dict(way(outer[:3], building="house"), id=12),
        dict(way(outer, **{"building:part": "yes"}), id=13),
        dict(relation, id=14, members=relation["members"][1:]),
        {"id": 16, "type": "node", "tags": {"building": "yes"}},
        way(outer, building="garage"),
    ]
    path = tmp_path / "osm.json"
    path.write_text(json.dumps({"elements": data}), encoding="utf-8")
    relation, repaired_way = read_building_features(path)
    assert relation.identifier == ("relation", 8)
    assert relation.tags["building"] == "school"
    assert relation.footprint.area == pytest.approx(116, abs=1e-6)
    assert repaired_way.identifier == ("way", 10)
    assert repaired_way.footprint.area == pytest.approx(8, abs=1e-6)


def test_matches_iou_at_threshold_and_resolves_conflicts_deterministically():
    buildings = [
        lod("first", 0, 10),
        lod("same", 0, 10),
        lod("below", 20, 30),
        lod("exact", 40, 50),
        lod("touching", 50, 60),
        lod("best", 100, 110),
        lod("partial", 102, 112),
        lod("inner", 44, 47),
    ]
    features = [
        osm(1, 0, 10, "house"),
        osm(1, 0, 10, "house"),
        osm(2, 0, 9, "garage"),
        osm(3, 20, 25, "school"),
        osm(4, 44, 50, "detached"),
        osm(5, 0, 10, "office"),
        osm(6, 100, 110, "apartments"),
    ]
    keys = {b.identifier: index for index, b in enumerate(buildings)}
    eaves = {key: 600 for key in keys.values()}
    expected = {
        key: only(kind)
        for key, kind in {0: "house", 1: "office", 3: "detached", 5: "apartments"}.items()
    }
    assert match_appearance(buildings, features, keys, eaves) == expected
    assert match_appearance(buildings[::-1], features[::-1], keys, eaves) == expected
    assert match_appearance(buildings, [], keys, eaves) == {}


def test_parts_inside_one_footprint_share_its_row_when_iou_fails():
    buildings = [
        lod("t1", 200, 210),
        lod("t2", 210, 220),
        lod("t3", 220, 230),
        lod("edge", 300, 310),
        lod("short", 400, 410),
        lod("both", 600, 610),
        lod("stronger", 700, 710),
        lod("main", 800, 810),
        lod("annex", 802, 806, top=4),
        lod("tall", 900, 910, top=20),
    ]
    features = [
        osm(1, 200, 230, "terrace"),
        osm(2, 304, 320, "shed"),
        osm(3, 404.1, 420, "garage"),
        osm(7, 595, 625, "second"),
        osm(6, 595, 625, "first"),
        osm(9, 700, 730, "high"),
        osm(5, 704, 730, "low"),
        osm(10, 800, 810, "house"),
        osm(11, 900, 912, "office"),
    ]
    keys = {b.identifier: index for index, b in enumerate(buildings)}
    eaves = {key: 600 for key in keys.values()}
    expected = {
        0: only("terrace"),
        1: only("terrace"),
        2: only("terrace"),
        3: only("shed"),
        5: only("first"),
        6: only("high"),
        7: only("house"),
    }
    assert match_appearance(buildings, features, keys, eaves) == expected
    assert match_appearance(buildings[::-1], features[::-1], keys, eaves) == expected


def test_each_part_checks_the_storey_height_against_its_own_eave():
    buildings = [lod("low", 0, 10), lod("high", 10, 20)]
    features = [
        BuildingFeature(
            ("way", 1), box(0, 0, 20, 10), {"building": "terrace", "building:levels": "2"}
        )
    ]
    keys = {"low": 0, "high": 1}
    rows = match_appearance(buildings, features, keys, {0: 439, 1: 440})
    assert rows == {0: only("terrace"), 1: only("terrace", 2)}


def test_dop_median_uses_only_valid_centres_after_half_metre_inset():
    pixels = np.full((3, 3, 5), 255, dtype="int16")
    pixels[:, 1, 1:4] = [[64, 255, 128], [128, 64, 255], [0, 255, 64]]
    photo = Orthophoto(pixels, from_origin(0, 1.2, 0.4, 0.4))
    roof = box(0, 0, 2, 1.2)
    assert photo.roof_color(roof) == bytes([55, 55, 13, 255])
    pixels[0, 1, 2] = -1
    assert photo.roof_color(roof) == bytes([30, 134, 4, 255])
    pixels[:, 1, 1:4] = -1
    assert photo.roof_color(roof) is None


def test_dop_median_excludes_courtyard_pixels():
    pixels = np.full((3, 11, 11), -1, dtype="int16")
    pixels[:, 3:8, 3:8] = 255
    photo = Orthophoto(pixels, from_origin(0, 4.4, 0.4, 0.4))
    shell = box(0, 0, 4.4, 4.4)
    courtyard = box(1, 1, 3.4, 3.4)
    assert photo.roof_color(shell) == bytes([255, 255, 255, 255])
    assert photo.roof_color(shell.difference(courtyard)) is None


def test_unsampled_roof_faces_take_the_median_of_the_sampled_faces():
    samples = [
        bytes([10, 200, 30, 255]),
        None,
        bytes([50, 100, 60, 255]),
        bytes([90, 20, 90, 255]),
    ]
    # The area weights move the median away from the plain median (50, 100, 60) of the samples.
    assert building_roof_color(samples, [5, 9, 1, 1]) == (10, 200, 30, 255)
    assert building_roof_color(samples, [1, 9, 1, 5]) == (90, 20, 90, 255)
    # At exactly half the weight the lower value wins.
    assert building_roof_color(samples[::3], [2, 2]) == (10, 20, 30, 255)
    assert building_roof_color([None, bytes([7, 8, 9, 255])], [3, 1]) == (7, 8, 9, 255)
    assert building_roof_color([None, None], [3, 1]) == ROOF_FALLBACK == (55, 55, 55, 254)


def test_roof_faces_without_a_sample_borrow_the_building_colour_and_keep_alpha_255():
    building = house()
    west = lambda polygon: polygon.centroid.x < E + 5  # noqa: E731
    one = SimpleNamespace(
        roof_color=lambda polygon: bytes([0, 9, 0, 255]) if west(polygon) else None
    )
    none = SimpleNamespace(roof_color=lambda polygon: None)
    for photo, expected in [(one, (0, 9, 0, 255)), (none, (55, 55, 55, 254))]:
        meshes, doc, binary = unpack(glb([building], 530, photo)[0])
        colours = attribute(meshes["Roofs"], doc, binary, "COLOR_0", "4u1")
        assert {tuple(colour) for colour in colours if colour[3] != 253} == {expected}


def test_roof_and_wall_vertices_share_the_building_key():
    meshes, doc, binary = unpack(glb([house()], 530, PHOTO)[0])
    for name in ("Walls", "Roofs"):
        assert set(attribute(meshes[name], doc, binary, "_BUILDING", "<f4")) == {14860195}


def test_empty_appearance_table_keeps_the_legacy_shape():
    import gzip
    import json

    from pipeline.appearance import OSM_FIELDS, osm_table

    plain = json.loads(gzip.decompress(osm_table({})))
    assert plain["fields"] == list(OSM_FIELDS)
    assert plain["rows"] == {}
    assert "facades" not in plain
