# SPDX-License-Identifier: GPL-3.0-or-later
import json
import math
import sqlite3
import struct
import xml.etree.ElementTree as ET
from contextlib import closing
from types import SimpleNamespace

import numpy as np
import pytest
import rasterio
from shapely import GeometryCollection, Point, Polygon
from shapely.errors import GEOSException
from shapely.geometry import LineString, MultiLineString, box
from test_build import BLDG, building, raster, way

from pipeline import CRS, E, N, buildings
from pipeline.buildings import GML, Building, read_building, read_buildings, triangles
from pipeline.glb import Buffer, MeshPart, glb, primitive
from pipeline.osm import read_osm, spawn, tree_kind
from pipeline.rasters import Orthophoto, linear_rgba, mosaic, terrain
from pipeline.trees import read_trees


def test_polygon_holes_and_winding():
    exterior = [(0, 0, 6), (0, 6, 6), (6, 6, 6), (6, 0, 6)]
    hole = [(2, 2, 6), (4, 2, 6), (4, 4, 6), (2, 4, 6)]
    vertices, faces = triangles([exterior, hole], roof=True)
    assert len(faces) == 8
    for face in faces:
        assert len(set(face)) == 3
    a, b, c = np.transpose(vertices[faces], (1, 0, 2))
    crosses = np.cross(b - a, c - a)
    assert np.all(crosses[:, 2] > 0)
    assert np.sum(crosses[:, 2]) / 2 == 32
    assert all(not box(2, 2, 4, 4).contains(Point(x, y)) for x, y, _ in (a + b + c) / 3)


@pytest.mark.parametrize(
    ("ring", "message"),
    [
        ([(1, 1, 1), (2, 2, 2)], "fewer than three"),
        ([(0, 0, 0), (1, 1, 1), (2, 2, 2)], "no area"),
        ([(0, 0, 0), (4, 4, 0), (0, 4, 0), (2, 0, 0)], "Invalid projected polygon"),
    ],
)
def test_invalid_polygons(ring, message):
    with pytest.raises(ValueError, match=message):
        triangles([ring], roof=True)


@pytest.mark.parametrize("raise_error", [True, False])
def test_failed_triangulation_extrudes_measured_height(monkeypatch, raise_error):
    x, y = E + 5, N + 5
    footprint = box(x, y, x + 5, y + 6)
    shell = [
        [(x, y, 535), (x + 5, y, 535), (x + 2, y + 2, 535), (x + 5, y + 6, 535), (x, y + 6, 535)]
    ]
    model = Building("test", footprint, 530, 7.25, [shell], [shell])

    def fail(_):
        if raise_error:
            raise GEOSException("degenerate input")
        return GeometryCollection()

    monkeypatch.setattr(buildings, "constrained_delaunay_triangles", fail)
    (walls, roofs), fallback = buildings.mesh_surfaces(model)
    assert fallback is True
    assert len(walls) == 4
    [(roof, plan)] = roofs
    vertices, faces = roof
    assert plan.equals(footprint)
    assert set(vertices[:, 2]) == {537.25}
    assert len(faces) == 2


def test_missing_wall_extrudes_courtyard():
    outside = box(E, N, E + 8, N + 8)
    inside = box(E + 2, N + 2, E + 6, N + 6)
    footprint = outside.difference(inside)
    model = Building("courtyard", footprint, 530, 5, [], [])
    (walls, roofs), fallback = buildings.mesh_surfaces(model)
    assert fallback is True
    assert len(walls) == 8
    assert roofs[0][1].area == 48
    data = buildings.collision([model])
    assert len(data) == 72
    assert struct.unpack_from("<IH", data) == (2, 4)
    for offset, ccw in [(6, True), (40, False)]:
        points = struct.unpack_from("<8f", data, offset)
        ring = list(zip(points[::2], points[1::2], strict=True))
        assert Polygon(ring).exterior.is_ccw is ccw


def test_citygml_fallback_footprint_and_height():
    root = ET.Element("CityModel")
    building(root, 0)
    feature = root.find(f".//{{{BLDG}}}Building")
    feature.remove(feature.find(f"{{{BLDG}}}measuredHeight"))
    feature.remove(feature.find(f".//{{{BLDG}}}GroundSurface/.."))
    instance = read_building(feature)
    assert instance.footprint.equals(box(E + 20, N + 20, E + 30, N + 30))
    assert (instance.base, instance.height) == (530, 8)
    with pytest.raises(ValueError, match="no polygonal footprint"):
        read_building(ET.Element(f"{{{BLDG}}}Building"))


def test_citygml_duplicate_id_and_position_elements(tmp_path):
    with pytest.raises(ValueError, match="No CityGML tiles"):
        list(read_buildings(tmp_path))
    root = ET.Element("CityModel")
    building(root, 0)
    building(root, 0)
    ET.SubElement(ET.SubElement(root, "cityObjectMember"), "Vegetation")
    ring = root.find(f".//{GML}LinearRing")
    values = ring.find(f"{GML}posList")
    ring.remove(values)
    groups = zip(*[iter(values.text.split())] * 3, strict=True)
    for position in groups:
        ET.SubElement(ring, f"{GML}pos").text = " ".join(position)
    ET.ElementTree(root).write(tmp_path / "tile.gml", encoding="utf-8")
    (model,) = read_buildings(tmp_path)
    assert model.identifier == "0"
    assert model.footprint.area == 100
    assert list(buildings.polygon_parts(GeometryCollection([model.footprint, Point(0, 0)]))) == [
        model.footprint
    ]


def test_forest_multipolygon_outer_segments_and_inner_ring(tmp_path):
    outer1 = way([(-100, -100), (100, -100), (100, 100)])["geometry"]
    outer2 = way([(100, 100), (-100, 100), (-100, -100)])["geometry"]
    inner = way([(-10, -10), (10, -10), (10, 10), (-10, 10), (-10, -10)])["geometry"]
    elements = [
        {
            "type": "relation",
            "tags": {"natural": "wood", "type": "multipolygon"},
            "members": [
                {"type": "way", "ref": 1, "role": "", "geometry": outer1},
                {"type": "way", "ref": 2, "role": "outer"},
                {"type": "way", "ref": 3, "role": "inner", "geometry": inner},
                {"type": "way", "ref": 4, "role": "outer"},
                {"type": "node", "ref": 5, "role": "label"},
            ],
        },
        {"type": "way", "id": 2, "geometry": outer2},
        way([(-10, -5), (10, -5)], highway="residential", name="Turnerstraße"),
    ]
    path = tmp_path / "osm.json"
    path.write_text(json.dumps({"elements": elements}), encoding="utf-8")
    _, forest = read_osm(path)
    assert [tree_kind(forest, x, 0) for x in (0, 25, 50, 90)] == [1, 1, 0, 1]


def test_spawn_clips_footprints_and_short_sections():
    terrain_grid = SimpleNamespace(height=lambda x, z: 1.5)
    roads = MultiLineString([[(-2, 0), (20, 0)], [(0, 1), (2, 1)]])
    footprint = box(-1, -0.5, 1, 0.5)
    model = SimpleNamespace(footprint=footprint)
    starts = spawn(roads, [model], terrain_grid)
    assert starts["player"] == pytest.approx([1.01, 1.5, 0, math.pi / 2])
    assert starts["car"] == pytest.approx([5.01, 1.5, 0, math.pi / 2])
    reverse = spawn(LineString([(-10, 0), (1, 0)]), [], terrain_grid)
    assert reverse == {"player": [0, 1.5, 0, -math.pi / 2], "car": [-4, 1.5, 0, -math.pi / 2]}
    with pytest.raises(ValueError, match="No 4 m of clear roadway"):
        spawn(LineString([(0, 0), (2, 0)]), [], terrain_grid)


def test_missing_tree_layer_ignored(tmp_path):
    path = tmp_path / "trees.gpkg"
    with closing(sqlite3.connect(path)) as con, con:
        con.execute("CREATE TABLE gpkg_geometry_columns (table_name, column_name)")
        con.execute("INSERT INTO gpkg_geometry_columns VALUES ('roads', 'geom')")
    assert read_trees(path, Polygon()) == b""


def test_raster_errors_and_color():
    pixels = np.array(
        [[[0, 0, 0], [255, 255, 0]], [[0, 0, 0], [0, 255, 0]], [[8, 8, 8], [0, 255, 0]]],
        dtype="int16",
    )
    photo = Orthophoto(pixels, rasterio.transform.from_origin(0, 2, 1, 1))
    with pytest.raises(ValueError, match="do not cover"):
        photo.webp()
    assert photo.roof_color(box(4, 4, 5, 5)) == bytes([55, 55, 55, 255])
    assert photo.roof_color(box(0, 0, 2, 1)) == bytes([255, 55, 55, 255])
    assert photo.roof_color(Polygon([(0, 2), (3, 2), (0, 0)])) == bytes([0, 0, 1, 255])
    assert linear_rgba([0, 10, 255]) == bytes([0, 1, 255, 255])


def test_terrain_invalid_tiles(tmp_path):
    with pytest.raises(ValueError, match="No GeoTIFF tiles"):
        terrain(tmp_path)
    tile = tmp_path / "test.tif"
    raster(tile, np.zeros((3, 24, 24)), "uint8")
    with pytest.raises(ValueError, match=f"Expected 1 band.*{CRS}"):
        mosaic(tmp_path, 1, "float32", -9999)
    grid = np.zeros((24, 24))
    grid[12:] = 900
    raster(tile, [grid], "float32")
    with pytest.raises(ValueError, match="exceeds Uint16"):
        terrain(tmp_path)


def test_reject_raw_output_and_empty_buildings(tmp_path):
    from pipeline.__main__ import build

    with pytest.raises(ValueError, match="outside the raw input"):
        build(tmp_path, tmp_path / "world")
    with pytest.raises(ValueError, match="No complete building geometry"):
        glb([], 500, None)


def test_glb_32bit_indices_skip_reserved_value():
    part = MeshPart(vertices=[(E, N, 500)] * 65536, indices=[0, 1, 65535])
    buffer = Buffer()
    result = primitive(part, buffer, 500, 0)
    assert buffer.accessors[result["indices"]]["componentType"] == 5125
    view = buffer.views[buffer.accessors[result["indices"]]["bufferView"]]
    assert struct.unpack_from("<3I", buffer.data, view["byteOffset"]) == (0, 1, 65535)
