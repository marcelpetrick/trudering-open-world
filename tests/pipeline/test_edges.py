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
from pipeline import glb as writer
from pipeline.buildings import (
    GML,
    Building,
    horizontal_polygon,
    mesh_surfaces,
    read_building,
    read_buildings,
    triangles,
)
from pipeline.glb import Buffer, MeshPart, glb, primitive
from pipeline.osm import CAR_DISTANCE, line_parts, read_osm, spawn, tree_kind
from pipeline.rasters import Orthophoto, Terrain, linear_rgba, mosaic, terrain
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
    assert horizontal_polygon(plan).equals(footprint)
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
    assert horizontal_polygon(roofs[0][1]).area == 48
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


def test_empty_and_non_area_shapes_give_no_polygon_parts():
    assert list(buildings.polygon_parts(Polygon())) == []
    assert list(buildings.polygon_parts(Point(0, 0))) == []


def test_car_line_parts_skip_points_and_short_lines():
    long_line = LineString([(0, 0), (CAR_DISTANCE, 0)])
    short_line = LineString([(0, 1), (CAR_DISTANCE / 2, 1)])
    shapes = GeometryCollection([long_line, short_line, Point(0, 0)])
    assert list(line_parts(shapes)) == [long_line]
    assert list(line_parts(Point(0, 0))) == []


def test_an_open_forest_way_makes_no_forest(tmp_path):
    elements = [
        way([(-100, -100), (100, -100), (100, 100)], natural="wood"),
        way([(-10, -5), (10, -5)], highway="residential", name="Turnerstraße"),
    ]
    path = tmp_path / "osm.json"
    path.write_text(json.dumps({"elements": elements}), encoding="utf-8")
    roads, forest = read_osm(path)
    assert forest.is_empty
    assert round(roads.length) == 20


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
    footprint = box(E - 1, N - 0.5, E + 1, N + 0.5)
    model = SimpleNamespace(footprint=footprint)
    starts = spawn(roads, [model], terrain_grid)
    assert starts["player"] == pytest.approx([1.01, 1.5, 0, math.pi / 2])
    assert starts["car"] == pytest.approx([5.01, 1.5, 0, math.pi / 2])
    reverse = spawn(LineString([(-10, 0), (1, 0)]), [], terrain_grid)
    assert reverse == {"player": [0, 1.5, 0, -math.pi / 2], "car": [-4, 1.5, 0, -math.pi / 2]}
    with pytest.raises(ValueError, match="No 4 m of clear roadway"):
        spawn(LineString([(0, 0), (2, 0)]), [], terrain_grid)


def test_spawn_checks_full_car_footprint():
    terrain_grid = SimpleNamespace(height=lambda x, z: 1.5)
    roads = MultiLineString([[(-2, 0), (12, 0)], [(-2, 8), (12, 8)]])
    # The first car centre is clear. The nose and its right side touch this wall.
    model = SimpleNamespace(footprint=box(E + 5.5, N - 1, E + 6, N - 0.8))
    starts = spawn(roads, [model], terrain_grid)
    assert starts["player"] == pytest.approx([-0.610671, 1.5, 0, math.pi / 2])
    assert starts["car"] == pytest.approx([3.389329, 1.5, 0, math.pi / 2])
    assert starts["car"][0] + 2.05 < 5.5


def test_spawn_mirrors_footprints_from_north_to_local_south():
    terrain_grid = SimpleNamespace(height=lambda x, z: 1.5)
    # The road runs 3 m south of the origin (local z = 3). The wall stands 3 m south in UTM,
    # so only the start next to it is blocked; a footprint left unmirrored would block nothing.
    road = LineString([(-10, 3), (20, 3)])
    model = SimpleNamespace(footprint=box(E - 1, N - 3.5, E + 1, N - 2.5))
    starts = spawn(road, [model], terrain_grid)
    assert starts["player"] == pytest.approx([-1.01, 1.5, 3, -math.pi / 2])
    assert starts["car"] == pytest.approx([-5.01, 1.5, 3, -math.pi / 2])


def test_spawn_uses_clear_end_of_a_short_road():
    terrain_grid = SimpleNamespace(height=lambda x, z: 1.5)
    road = LineString([(0, 0), (5, 0)])
    model = SimpleNamespace(footprint=box(E + 2, N - 0.95, E + 2.01, N - 0.85))
    starts = spawn(road, [model], terrain_grid)
    assert starts == {
        "player": [1, 1.5, 0, math.pi / 2],
        "car": [5, 1.5, 0, math.pi / 2],
    }


def test_measured_height_reconciles_a_valid_gabled_shell():
    root = ET.Element("root")
    building(root, 0)
    feature = root[0].find(f"{{{BLDG}}}Building")
    feature.find(f"{{{BLDG}}}measuredHeight").text = "10"
    model = read_building(feature)
    (walls, roofs), fallback = mesh_surfaces(model)
    assert fallback is False
    assert sorted({float(y) - model.base for (points, _), _ in roofs for _, _, y in points}) == [
        7,
        10,
    ]
    assert sorted({float(y) - model.base for (points, _), _ in walls for _, _, y in points}) == [
        0,
        7,
        10,
    ]


def gabled(height):
    root = ET.Element("root")
    building(root, 0)
    feature = root[0].find(f"{{{BLDG}}}Building")
    feature.find(f"{{{BLDG}}}measuredHeight").text = height
    return read_building(feature)


def tent(height):
    a, b, c, d = (20, 20, 530), (30, 20, 530), (30, 30, 530), (20, 30, 530)
    j, k = (25, 20, 533), (25, 30, 533)
    walls = [[[a, b, j]], [[c, d, k]]]
    roofs = [[[a, j, k, d]], [[j, b, c, k]]]
    return Building("0", box(20, 20, 30, 30), 530.0, float(height), walls, roofs)


# The gabled eave is 5 m above its base and its ridge 3 m higher, so 3 m leaves no wall.
# The tent roof starts at its base, so it has no wall to stretch to 5 m.
@pytest.mark.parametrize(("shape", "height"), [(gabled, "2"), (gabled, "3"), (tent, "5")])
def test_measured_height_error_names_building_when_roof_cannot_fit(shape, height):
    model = shape(height)
    with pytest.raises(ValueError, match=r"^Building 0: roof cannot fit measuredHeight$"):
        mesh_surfaces(model)


def test_measured_height_error_names_building_if_adjusted_shell_cannot_triangulate(monkeypatch):
    root = ET.Element("root")
    building(root, 0)
    feature = root[0].find(f"{{{BLDG}}}Building")
    feature.find(f"{{{BLDG}}}measuredHeight").text = "10"
    model = read_building(feature)
    triangulate = buildings.triangulate_shell

    def reject_adjusted_geometry(walls, roofs):
        if roofs is not model.roofs:
            raise GEOSException("adjusted roof")
        return triangulate(walls, roofs)

    monkeypatch.setattr(buildings, "triangulate_shell", reject_adjusted_geometry)
    with pytest.raises(ValueError, match="Building 0: cannot reconcile measuredHeight"):
        mesh_surfaces(model)


@pytest.mark.parametrize("output", [b"", b"glTX"])
def test_compress_rejects_encoder_output_that_is_not_a_glb(monkeypatch, output):
    def encoder(command, **options):
        return SimpleNamespace(stdout=output)

    monkeypatch.setattr(writer.subprocess, "run", encoder)
    with pytest.raises(ValueError, match=r"^Mesh encoder wrote no GLB$"):
        writer.compress(b"glTF source")


def test_height_query_uses_the_rendered_triangles():
    grid = np.zeros((2, 2), dtype="uint16")
    grid[1, 1] = 400
    field = Terrain(530, grid)
    assert [
        field.height(x, z) for x, z in [(-1099.5, -1099.5), (-1099, -1099), (-1098.5, -1098.5)]
    ] == [0, 0, 2]


def test_height_query_clamps_at_world_edges():
    field = Terrain(530, np.array([[0, 100], [200, 400]], dtype="uint16"))
    assert field.height(-1101, -1101) == 0
    assert field.height(-1097, -1097) == 4


def test_missing_tree_layer_ignored(tmp_path):
    path = tmp_path / "trees.gpkg"
    with closing(sqlite3.connect(path)) as con, con:
        con.execute("CREATE TABLE gpkg_geometry_columns (table_name, column_name)")
        con.execute("INSERT INTO gpkg_geometry_columns VALUES ('roads', 'geom')")
    assert read_trees(path, Polygon()) == (b"", b"")


def test_raster_errors_and_color():
    pixels = np.array(
        [[[0, 0, 0], [255, 255, 0]], [[0, 0, 0], [0, 255, 0]], [[8, 8, 8], [0, 255, 0]]],
        dtype="int16",
    )
    photo = Orthophoto(pixels, rasterio.transform.from_origin(0, 2, 1, 1))
    with pytest.raises(ValueError, match="do not cover"):
        photo.webp()
    assert photo.roof_color(box(4, 4, 6, 6)) is None
    assert photo.roof_color(box(0, 0, 2, 1)) is None
    assert photo.roof_color(box(0, 0, 2, 2)) is None
    assert photo.roof_color(box(-0.2, -0.2, 2.2, 2.2)) == bytes([55, 0, 1, 255])
    assert linear_rgba([0, 10, 255]) == bytes([0, 1, 255, 255])


def test_terrain_invalid_tiles(tmp_path, monkeypatch):
    import pipeline

    monkeypatch.setattr(pipeline, "CIRCLES", (pipeline.START_CIRCLE,))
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
