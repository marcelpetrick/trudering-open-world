# SPDX-License-Identifier: GPL-3.0-or-later
import gzip
import hashlib
import json
import math
import runpy
import sqlite3
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
from contextlib import closing
from pathlib import Path

import numpy as np
import pytest
import rasterio
from PIL import Image
from rasterio.transform import from_origin
from rasterio.warp import transform

from pipeline.appearance import seed
from pipeline.rasters import Orthophoto, unpack_terrain
from pipeline.roads import decode
from pipeline.world_files import file_checks

E, N = 700606, 5332274
GML = "http://www.opengis.net/gml"
BLDG = "http://www.opengis.net/citygml/building/1.0"


def run_pipeline(monkeypatch):
    """Runs `python -m pipeline` in-process with the patched sys.argv.

    Other tests import pipeline.__main__; drop it first, or runpy warns that the module is
    already loaded and runs a second copy of it.
    """
    monkeypatch.delitem(sys.modules, "pipeline.__main__", raising=False)
    runpy.run_module("pipeline", run_name="__main__")


def build_command(raw, out):
    paths = {"--raw": raw, "--out": out, "--tables": out.parent / "tables"}
    return ["pipeline", "build", *(str(part) for pair in paths.items() for part in pair)]


def raster(path, pixels, dtype, *, size=24, res=100, **tags):
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=size,
        height=size,
        count=len(pixels),
        dtype=dtype,
        crs="EPSG:25832",
        transform=from_origin(E - 1200, N + 1200, res, res),
    ) as dataset:
        dataset.write(np.asarray(pixels, dtype=dtype))
        dataset.update_tags(**tags)


def building(parent, offset):
    member = ET.SubElement(parent, "cityObjectMember")
    feature = ET.SubElement(member, f"{{{BLDG}}}Building", {f"{{{GML}}}id": str(offset)})
    ET.SubElement(feature, f"{{{BLDG}}}measuredHeight").text = "8"
    a, b, c, d = (20, 20, 530), (30, 20, 530), (30, 30, 530), (20, 30, 530)
    f, g, h, i = (20, 20, 535), (30, 20, 535), (30, 30, 535), (20, 30, 535)
    j, k = (25, 20, 538), (25, 30, 538)
    for name, points in [
        ("Ground", [a, d, c, b]),
        ("Wall", [a, b, g, j, f]),
        ("Wall", [b, c, h, g]),
        ("Wall", [c, d, i, k, h]),
        ("Wall", [d, a, f, i]),
        ("Roof", [f, j, k, i]),
        ("Roof", [j, g, h, k]),
    ]:
        bounded = ET.SubElement(feature, f"{{{BLDG}}}boundedBy")
        surface = ET.SubElement(bounded, f"{{{BLDG}}}{name}Surface")
        polygon = ET.SubElement(surface, f"{{{GML}}}Polygon")
        ring = ET.SubElement(polygon, f"{{{GML}}}exterior")
        linear_ring = ET.SubElement(ring, f"{{{GML}}}LinearRing")
        ET.SubElement(linear_ring, f"{{{GML}}}posList").text = " ".join(
            f"{E + x + offset} {N + y} {height}" for x, y, height in [*points, points[0]]
        )


def point(e, n, envelope=False):
    return (
        struct.pack("<2sBBi", b"GP", 0, 3 if envelope else 1, 25832)
        + (struct.pack("<4d", e, e, n, n) if envelope else b"")
        + struct.pack("<BIdd", 1, 1, e, n)
    )


def tree_database(path):
    with closing(sqlite3.connect(path)) as con, con:
        con.execute("CREATE TABLE gpkg_geometry_columns (table_name, column_name)")
        for row in (5332, 5333):
            table = f"{row}_trees"
            con.execute("INSERT INTO gpkg_geometry_columns VALUES (?, 'geom')", (table,))
            con.execute(
                f'CREATE TABLE "{table}" (fid INTEGER PRIMARY KEY, geom, ID, dgmhoehe, baumhoehe)'
            )
            con.execute(
                f'CREATE VIRTUAL TABLE "rtree_{table}_geom" USING rtree(id,minx,maxx,miny,maxy)'
            )
        for fid, x, y, height in [(1, 41.24, 49.05, 12.345), (2, -44, -30, 8), (3, 900, 600, 20)]:
            e, n = E + x, N + y
            con.execute(
                'INSERT INTO "5332_trees" VALUES (?, ?, ?, 530, ?)',
                (fid, point(e, n, fid == 1), fid, height),
            )
            con.execute(
                'INSERT INTO "rtree_5332_trees_geom" VALUES (?, ?, ?, ?, ?)', (fid, e, e, n, n)
            )


def way(coordinates, **tags):
    xs, ys = zip(*coordinates, strict=True)
    lons, lats = transform("EPSG:25832", "EPSG:4326", [E + x for x in xs], [N + y for y in ys])
    return {
        "type": "way",
        "tags": tags,
        "geometry": [{"lon": lon, "lat": lat} for lon, lat in zip(lons, lats, strict=True)],
    }


# The real steps, also while a test has the kept pictures in their place.
DRAW = {"webp": Orthophoto.webp, "tiles": Orthophoto.tiles}


def draw_once(monkeypatch, pictures):
    """Lets a build take the ground pictures from `pictures`, and draw only what is not there.

    They depend on the photo, its place and the area of the world, and on nothing else.
    """
    import pipeline

    def kept(name):
        def draw(photo):
            pixels = hashlib.sha256(photo.pixels.tobytes()).digest()
            key = (name, pipeline.CIRCLES, photo.transform, photo.pixels.shape, pixels)
            if key not in pictures:
                drawn = DRAW[name](photo)
                pictures[key] = drawn if isinstance(drawn, bytes) else list(drawn)
            return pictures[key]

        return draw

    for name in DRAW:
        monkeypatch.setattr(Orthophoto, name, kept(name))


@pytest.fixture
def raw(tmp_path, request, monkeypatch, ground_pictures):
    import pipeline

    draw_once(monkeypatch, ground_pictures)
    monkeypatch.setattr(pipeline, "CIRCLES", (pipeline.START_CIRCLE,))
    # This small world has no schools.
    monkeypatch.setattr("pipeline.shops.SCHOOLS", {})
    with_dates = getattr(request, "param", True)
    raw = tmp_path / "raw"
    for folder in ("dgm1", "dop40", "lod2", "trees"):
        (raw / folder).mkdir(parents=True)
    ones = np.ones((24, 24))
    raster(
        raw / "dgm1" / "tile.tif",
        [530 * ones + np.arange(24)[:, None]],
        "float32",
        **({"TIFFTAG_DATETIME": "2022:02:23 00:00:00"} if with_dates else {}),
    )
    rgb = np.array([64 * ones, 128 * ones, 192 * ones])
    rgb[:, :4] = 0
    raster(
        raw / "dop40" / "tile.tif",
        rgb,
        "uint8",
        **({"BILDFLUG_DATUM": "24.08.2024"} if with_dates else {}),
    )
    root = ET.Element("CityModel")
    building(root, 0)
    building(root, 1100)
    ET.ElementTree(root).write(raw / "lod2" / "tile.gml", encoding="utf-8")
    tree_database(raw / "trees" / "124028_baeume.gpkg")
    street = way([(-50, 5), (50, 5)], highway="residential", name="Turnerstraße") | {
        "id": 1001,
        "nodes": [1001, 1002],
    }
    forest = way([(-100, -100), (0, -100), (0, 0), (-100, 0), (-100, -100)], natural="wood")
    osm = {"elements": [street, forest], "osm3s": None}
    if with_dates:
        osm["osm3s"] = {"timestamp_osm_base": "2026-12-14T13:24:36Z"}
    (raw / "osm.json").write_text(json.dumps(osm), encoding="utf-8")
    return raw


def glb(path):
    data = path.read_bytes()
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
    assert (magic, version, size, kind) == (b"glTF", 2, len(data), b"JSON")
    bin_length, bin_kind = struct.unpack_from("<I4s", data, 20 + length)
    assert (bin_length, bin_kind) == (len(data) - 28 - length, b"BIN\x00")
    return json.loads(data[20 : 20 + length]), data[28 + length :]


def accessor(document, binary, index, dtype):
    access = document["accessors"][index]
    view = document["bufferViews"][access["bufferView"]]
    return np.frombuffer(binary, dtype=dtype, count=access["count"], offset=view["byteOffset"])


def test_landclass_priorities_and_road_widths(tmp_path):
    from pipeline import area_bounds
    from pipeline.landclass import landclass

    def area(x1, y1, x2, y2, **tags):
        return way([(x1, y1), (x2, y1), (x2, y2), (x1, y2), (x1, y1)], **tags)

    wood = area(-10, -10, 10, 10)
    clearing = area(-6, -6, -3, -3)
    elements = [
        area(-20, -20, 20, 20, leisure="garden"),
        {
            "type": "relation",
            "tags": {"type": "multipolygon", "landuse": "forest"},
            "members": [
                {"type": "way", "role": role, "geometry": ring["geometry"]}
                for role, ring in [("outer", wood), ("inner", clearing)]
            ],
        },
        area(-7, 4, -2, 8, highway="pedestrian", area="yes"),
        area(-2, -2, 2, 2, natural="water"),
        way([(-18, 0), (18, 0)], highway="residential", width="8 m"),
        way([(-18, 10), (18, 10)], highway="footway", width="invalid"),
        way([(-18, 13), (18, 13)], highway="footway", width="0"),
        way([(-18, -13), (18, -13)], highway="path", surface="gravel"),
        way([(-18, -16), (18, -16)], highway="residential", tunnel="yes"),
        way([(-18, -18), (18, -18)], highway="pedestrian", area="yes"),
        area(12, -8, 16, -4, amenity="parking", surface="asphalt"),
        way([(-18, 16), (18, 16)], highway="track", surface="asphalt"),
        {"type": "node", "tags": {"landuse": "grass"}},
        {"type": "way", "tags": {"highway": "service"}},
    ]
    path = tmp_path / "osm.json"
    path.write_text(json.dumps({"elements": elements}), encoding="utf-8")
    mask = landclass(path)
    points = [(-23, 0), (-16, 5), (3, 5), (-5, -5), (-4, 6), (0, 0), (-16, 3)]
    points += [(-16, 4), (-16, 10), (-16, 13), (-16, -13), (-16, -16), (-16, -18)]
    points += [(14, -6), (-16, 16)]
    x_min, z_min, _, _ = area_bounds()
    assert [int(mask[-y - z_min - 1, x - x_min]) for x, y in points] == [
        0,
        1,
        2,
        1,
        3,
        4,
        3,
        1,
        3,
        3,
        1,
        1,
        1,
        3,
        3,
    ]
    path.write_text('{"elements": []}', encoding="utf-8")
    assert not landclass(path).any()

    # A multipolygon without members and a closed way with no area burn nothing.
    empty = {"type": "relation", "tags": {"landuse": "grass", "type": "multipolygon"}}
    flat = way([(0, 0), (10, 0), (10, 0), (0, 0)], landuse="grass")
    path.write_text(json.dumps({"elements": [{**empty, "members": []}, flat]}), encoding="utf-8")
    assert not landclass(path).any()


def junction_elements():
    cross = [
        {**way([(-50, 0), (0, 0), (50, 0)], highway="residential", name="Turnerstraße")},
        {**way([(0, 0), (0, -50)], highway="residential", name="Reiherweg")},
        {**way([(300, 300), (350, 300)], highway="footway", name="Fußweg")},
    ]
    node_lists = ([1, 2, 3], [2, 4], [5, 6])
    for identifier, (item, nodes) in enumerate(zip(cross, node_lists, strict=True), start=1):
        item.update(id=identifier, nodes=nodes)
    return cross


def test_build_writes_street_signs_and_ground_pictures_deterministically(
    raw, tmp_path, monkeypatch
):
    osm_path = raw / "osm.json"
    osm = json.loads(osm_path.read_text(encoding="utf-8"))
    osm["elements"][:1] = junction_elements()
    osm_path.write_text(json.dumps(osm), encoding="utf-8")
    first, second = tmp_path / "first", tmp_path / "second"
    for out in (first, second):
        monkeypatch.setattr(sys, "argv", build_command(raw, out))
        run_pipeline(monkeypatch)
        # The second build draws its own ground pictures, so the kept ones are proven right.
        draw_once(monkeypatch, {})

    pictures = [path.relative_to(first) for path in first.rglob("*.webp")]
    assert len(pictures) == 26
    for path in pictures:
        assert (first / path).read_bytes() == (second / path).read_bytes()
    data = (first / "signs.json").read_bytes()
    assert data == (second / "signs.json").read_bytes()
    assert data.startswith(b'{"signs":[{"x":')
    document = json.loads(data)
    (sign,) = document["signs"]
    assert (sign["x"], sign["z"]) == pytest.approx((-3.3, 3.3), abs=0.01)
    assert sorted((plate["name"], plate["heading"]) for plate in sign["plates"]) == [
        ("Reiherweg", pytest.approx(math.pi / 2, abs=1e-4)),
        ("Turnerstraße", pytest.approx(0, abs=1e-4)),
    ]
    assert sorted(street["name"] for street in document["streets"]) == [
        "Reiherweg",
        "Turnerstraße",
    ]
    manifest = json.loads((first / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["files"]["signs"] == "signs.json"
    assert manifest["counts"]["signs"] == 1


def test_build_ships_street_life_and_splits_lanes_at_a_signal(raw, tmp_path, monkeypatch):
    street = way([(-50, -40), (0, -40), (50, -40)], highway="tertiary", lit="yes") | {
        "id": 1,
        "nodes": [1, 2, 3],
    }
    signal = {"type": "node", "id": 2, "tags": {"highway": "traffic_signals"}}
    osm_path = raw / "osm.json"
    osm = json.loads(osm_path.read_text(encoding="utf-8"))
    osm["elements"] += [street, signal]
    osm_path.write_text(json.dumps(osm), encoding="utf-8")

    out = tmp_path / "world"
    monkeypatch.setattr(sys, "argv", build_command(raw, out))
    run_pipeline(monkeypatch)
    manifest = json.loads((out / "manifest.json").read_bytes())
    assert manifest["files"]["streetlife"] == "streetlife.json"
    streetlife = json.loads((out / manifest["files"]["streetlife"]).read_bytes())
    assert streetlife["signalNodes"] == [2]
    # One approach per travel direction; -pi and pi are the same heading.
    approaches = streetlife["signalApproaches"]
    assert sorted([node, abs(heading), group] for node, heading, group in approaches) == [
        [2, 0.0, 0],
        [2, 3.1416, 0],
    ]
    assert len(streetlife["signals"]) == 2
    assert len(streetlife["lamps"]) == 3
    centre = [item["p"] for item in streetlife["markings"] if item.get("d") == [3, 6]]
    assert [[-49.94, 40], [-3, 40]] in centre
    assert [[3, 40], [49.94, 40]] in centre
    graph = json.loads((out / manifest["files"]["roadgraph"]).read_bytes())
    junction = graph["nodes"]["id"].index(2)
    arrivals = [lane["p"][-2:] for lane in graph["lanes"] if lane.get("to") == junction]
    assert sorted(arrivals) == [[-30, 415], [30, 385]]


def test_the_shops_command_makes_the_same_files_as_the_build(raw, tmp_path, monkeypatch, capsys):
    """REQ-050: shops.json can be built alone and leaves every other file as it is."""
    osm_path = raw / "osm.json"
    osm = json.loads(osm_path.read_text(encoding="utf-8"))
    [spot, _] = way([(25, 21), (26, 21)])["geometry"]
    tags = {"shop": "bakery", "name": "Bäckerei Müller"}
    osm["elements"].append({"type": "node", "id": 7, "tags": tags} | spot)
    osm_path.write_text(json.dumps(osm), encoding="utf-8")
    out = tmp_path / "world"
    monkeypatch.setattr(sys, "argv", build_command(raw, out))
    run_pipeline(monkeypatch)
    built = {path: path.read_bytes() for path in out.rglob("*") if path.is_file()}
    [place] = json.loads(built[out / "shops.json"])["places"]
    # The house of the fixture stands 15 m north of the street, so its sign faces south (+z).
    assert (place["name"], place["sign"]) == (
        "Bäckerei Müller",
        {"x": 25, "z": -20, "heading": round(math.pi / 2, 4)},
    )

    (out / "shops.json").unlink()
    manifest = json.loads(built[out / "manifest.json"])
    del manifest["files"]["shops"]
    (out / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    capsys.readouterr()
    monkeypatch.setattr(sys, "argv", ["pipeline", "shops", "--raw", str(raw), "--out", str(out)])
    run_pipeline(monkeypatch)
    assert {path: path.read_bytes() for path in out.rglob("*") if path.is_file()} == built
    assert "Places for missions: bakery 1," in capsys.readouterr().out


@pytest.mark.parametrize("raw", [False], indirect=True)
def test_world_build_moves_a_tree_to_its_alkis_roadside(raw, tmp_path, capsys):
    from shapely.geometry import box

    from pipeline.__main__ import build
    from tests.pipeline.test_alkis import district_archive

    districts = raw / "alkis"
    districts.mkdir()
    district_archive(
        districts / "tn_09162.zip",
        [
            ("Straßenverkehr", "", [box(20, -54, 60, -43).exterior]),
        ],
    )
    district_archive(districts / "tn_09184.zip", [])
    osm = raw / "osm.json"
    document = json.loads(osm.read_bytes())
    document["elements"].append(
        way([(20, 49), (60, 49)], highway="residential", width="4", sidewalk="no")
        | {"id": 1003, "nodes": [1003, 1004]}
    )
    osm.write_text(json.dumps(document), encoding="utf-8")
    out = tmp_path / "world"
    build(raw, out)
    records = list(struct.iter_unpack("<hhH", (out / "trees.bin").read_bytes()))
    assert records == [(412, -518, 1234), (-440, 300, 800)]
    assert len((out / "tree-landclass.bin").read_bytes()) == len(records)
    assert (
        "Tree trunks on the road: 1 touching it and 1 within 0.5 m before, "
        "0 within 0.5 m after (1 moved, 0 dropped)" in capsys.readouterr().out
    )


@pytest.mark.parametrize("raw", [False], indirect=True)
def test_build_writes_world(raw, tmp_path, monkeypatch, capsys):
    from pipeline import glb as writer

    original_path = tmp_path / "before-meshopt.glb"
    compress = writer.compress

    def capture_source(model):
        original_path.write_bytes(model)
        return compress(model)

    monkeypatch.setattr(writer, "compress", capture_source)
    out = tmp_path / "world"
    monkeypatch.setattr(sys, "argv", build_command(raw, out))
    run_pipeline(monkeypatch)
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["format"] == 2
    assert manifest["crs"] == "EPSG:25832"
    assert manifest["origin"] == {"e": E, "n": N, "h": 530}
    assert (manifest["radius"], manifest["extent"]) == (1000, 1100)
    assert manifest["counts"] == {"buildings": 1, "trees": 2, "signs": 0, "lanes": 4}
    assert manifest["groundTiles"] == {
        "size": 512,
        "px": 1280,
        "xMin": -1100,
        "zMin": -1100,
        "files": [f"ground/{i}_{j}.webp" for j in range(5) for i in range(5)],
    }
    assert "sourceDates" not in manifest
    sizes = capsys.readouterr().out
    assert "1 buildings, 2 trees" in sizes
    assert manifest["files"] == {
        "terrain": "terrain.bin.gz",
        "ground": "ground.webp",
        "landclass": "landclass.png",
        "buildings": "buildings.glb.gz",
        "buildingAppearance": "building-appearance-osm.json.gz",
        "trees": "trees.bin",
        "treeClasses": "tree-landclass.bin",
        "collision": "collision.bin.gz",
        "signs": "signs.json",
        "roadgraph": "roadgraph.json",
        "roads": "roads.bin.gz",
        "streetlife": "streetlife.json",
        "shops": "shops.json",
    }
    assert (out / "shops.json").read_bytes() == b'{"format":1,"places":[]}'
    assert "bakery 0, supermarket 0, pharmacy 0, car_repair 0, school 0; 0 left out" in sizes
    header, meshes, edges = decode(gzip.decompress((out / manifest["files"]["roads"]).read_bytes()))
    assert header["stats"]["carriagewayKm"] == 0.1
    assert {mesh.material for mesh in meshes} == {"asphalt"}
    assert edges == []
    assert manifest["terrain"] == {
        "width": 1101,
        "height": 1101,
        "step": 2,
        "xMin": -1100,
        "zMin": -1100,
        "heightUnit": 0.01,
    }
    for path in out.rglob("*"):
        if path.is_file():
            assert f"{path.relative_to(out)}: {path.stat().st_size:,} bytes" in sizes

    # REQ-080: the game compares each file with its entry in the manifest.
    shipped = {str(path.relative_to(out)) for path in out.rglob("*") if path.is_file()}
    assert set(manifest["fileChecks"]) == shipped - {"manifest.json"}
    assert manifest["fileChecks"] == file_checks(
        (name, (out / name).read_bytes()) for name in shipped - {"manifest.json"}
    )
    assert len(shipped) == 14 + 25

    heights = gzip.decompress((out / "terrain.bin.gz").read_bytes())
    terrain = unpack_terrain(heights, 1101, 1101)
    assert (terrain[0, 0], terrain[550, 550], terrain[-1, -1]) == (50, 1150, 2250)
    with Image.open(out / "ground.webp") as ground:
        assert (ground.format, ground.size) == ("WEBP", (4096, 4096))
        assert ground.getpixel((100, 100)) == (10, 10, 10)
        assert ground.getpixel((4095, 4095)) == pytest.approx((74, 128, 179), abs=2)
    with Image.open(out / "ground/4_4.webp") as tile:
        assert (tile.format, tile.size) == ("WEBP", (1280, 1280))
    with Image.open(out / "landclass.png") as mask:
        assert (mask.format, mask.mode, mask.size) == ("PNG", "L", (2200, 2200))
        assert [mask.getpixel(point) for point in [(1050, 1150), (1100, 1095), (1100, 1085)]] == [
            2,
            3,
            0,
        ]

    assert (out / "tree-landclass.bin").read_bytes() == bytes([5, 6])  # birch, spruce
    assert list(struct.iter_unpack("<hhH", (out / "trees.bin").read_bytes())) == [
        (412, -490, 1234),
        (-440, 300, 800),
    ]
    assert struct.unpack("<IH8f", gzip.decompress((out / "collision.bin.gz").read_bytes())) == (
        1,
        4,
        20,
        -20,
        20,
        -30,
        30,
        -30,
        30,
        -20,
    )
    assert manifest["spawn"]["player"][:3] == pytest.approx([0, 11.45, -5], abs=1e-6)
    assert manifest["spawn"]["car"][:3] == pytest.approx([4, 11.45, -5], abs=1e-6)
    assert manifest["spawn"]["car"][3] == pytest.approx(np.pi / 2)

    model = out / "buildings.glb"
    model.write_bytes(gzip.decompress((out / "buildings.glb.gz").read_bytes()))
    document, binary = glb(model)
    assert document.get("extensionsRequired") == ["EXT_meshopt_compression"]
    assert {
        view["extensions"]["EXT_meshopt_compression"]["mode"] for view in document["bufferViews"]
    } == {"ATTRIBUTES", "TRIANGLES"}
    binary = subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            """
            import { readFileSync } from "node:fs";
            import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

            const glb = readFileSync(process.argv[1]);
            const jsonEnd = 20 + glb.readUInt32LE(12);
            const doc = JSON.parse(glb.toString("utf8", 20, jsonEnd));
            const input = glb.subarray(jsonEnd + 8);
            const output = Buffer.alloc(doc.buffers[1].byteLength);
            await MeshoptDecoder.ready;
            for (const view of doc.bufferViews) {
              const ext = view.extensions.EXT_meshopt_compression;
              MeshoptDecoder.decodeGltfBuffer(
                output.subarray(view.byteOffset, view.byteOffset + view.byteLength),
                ext.count, ext.byteStride,
                input.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength),
                ext.mode, ext.filter ?? "NONE",
              );
            }
            process.stdout.write(output);
            """,
            str(model),
        ],
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    source_document, source_binary = glb(original_path)
    # A place is at most 2 mm off and a wall coordinate 8 mm; everything else is exact.
    (mesh,) = document["meshes"]
    limits = {
        part["attributes"][name]: limit
        for part in mesh["primitives"]
        for name, limit in (("POSITION", 0.002), ("TEXCOORD_0", 0.008))
        if name in part["attributes"]
    }
    for index, (view, access, old) in enumerate(
        zip(
            document["bufferViews"],
            document["accessors"],
            source_document["accessors"],
            strict=True,
        )
    ):
        for end in ("min", "max"):
            assert access.pop(end, []) == pytest.approx(old.pop(end, []), abs=0.002)
        assert access == old
        offset, length = view["byteOffset"], view["byteLength"]
        source = source_binary[offset : offset + length]
        decoded = binary[offset : offset + length]
        extension = view["extensions"]["EXT_meshopt_compression"]
        assert extension.get("filter") == ("EXPONENTIAL" if index in limits else None)
        if index in limits:
            numbers = np.frombuffer(decoded, "<f4").astype("float64")
            error = np.abs(numbers - np.frombuffer(source, "<f4"))
            assert error.max() <= limits[index]
        elif view["target"] == 34963:
            before = np.frombuffer(source, dtype="<u2").reshape(-1, 3)
            after = np.frombuffer(decoded, dtype="<u2").reshape(-1, 3)
            rotations = [np.all(after == np.roll(before, i, axis=1), axis=1) for i in range(3)]
            assert np.any(rotations, axis=0).all()
        else:
            assert decoded == source
    walls, roofs, plinths = mesh["primitives"]
    names = [document["materials"][p["material"]]["name"] for p in mesh["primitives"]]
    assert names == ["Walls", "Roofs", "Plinths"]
    shading = {"POSITION", "TEXCOORD_0", "COLOR_0", "_BUILDING", "_WALL"}
    assert set(walls["attributes"]) == shading
    assert set(plinths["attributes"]) == {"POSITION", "COLOR_0"}
    assert set(roofs["attributes"]) == {"POSITION", "COLOR_0", "_BUILDING"}
    # Walls are cut into height bands; the roof gains eave and verge trim.
    for primitive, count in [(walls, 42), (plinths, 48)]:
        assert document["accessors"][primitive["indices"]]["count"] == count
    roof = accessor(document, binary, roofs["attributes"]["POSITION"], "<3f").astype("float64")
    color = accessor(document, binary, roofs["attributes"]["COLOR_0"], "4u1")
    roof = roof[color[:, 3] != 253]
    ridge = {tuple(point) for point in np.round(roof[np.isclose(roof[:, 1], 8)], 3)}
    assert ridge == {(25, 8, -19.6), (25, 8, -20), (25, 8, -30), (25, 8, -30.4)}
    assert len(roof) == 32
    assert set(map(tuple, color[color[:, 3] != 253])) == {(55, 55, 55, 254)}
    # No part of the game reads the shapes, so they stay out of the world folder.
    shape = json.loads(gzip.decompress((tmp_path / "tables/building-shape.json.gz").read_bytes()))
    assert shape == {"fields": ["eaveCm", "storeys"], "rows": {"14409505": [500, 2]}}
    keys = accessor(document, binary, walls["attributes"]["_BUILDING"], "<f4")
    assert set(keys) == {14409505}


def test_build_writes_osm_appearance_separately(raw, tmp_path):
    from pipeline.__main__ import build

    path = raw / "osm.json"
    plain = path.read_text(encoding="utf-8")
    osm = json.loads(plain)
    tagged_house = way(
        [(20, 20), (30, 20), (30, 30), (20, 30), (20, 20)],
        building="house",
        **{
            "building:colour": "Beige",
            "building:levels": "2",
            "building:material": "Brick",
            "roof:colour": "#a30",
            "roof:material": "roof_tiles",
        },
    )
    osm["elements"].append(dict(tagged_house, id=1))
    path.write_text(json.dumps(osm), encoding="utf-8")
    out = tmp_path / "world"
    tables = tmp_path / "tables"
    build(raw, out, tables)

    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["files"].get("buildingAppearance") == "building-appearance-osm.json.gz"
    compressed = (out / manifest["files"]["buildingAppearance"]).read_bytes()
    assert int.from_bytes(compressed[4:8], "little") == 0
    table = json.loads(gzip.decompress(compressed))
    assert table["rows"] == {"14409505": ["house", "#f5f5dc", 2, "brick", "#aa3300", "roof_tiles"]}
    (style,) = table["facades"].values()
    assert style[:6] == ["brick", "#f5f5dc", "roof_tiles", 2, 0, False]
    assert style[-1][2:] == [1, 2.1]
    assert table["fields"] == [
        "building",
        "building:colour",
        "building:levels",
        "building:material",
        "roof:colour",
        "roof:material",
    ]
    assert table["notice"] == {
        "what": "Building appearance tags",
        "text": "© OpenStreetMap contributors, available under the ODbL",
        "licence": "ODbL 1.0",
        "url": "https://www.openstreetmap.org/copyright",
        "data": "building-appearance-osm.json.gz",
        "licenceUrl": "https://opendatacommons.org/licenses/odbl/1-0/",
    }
    # ODbL separation (D-010): no OSM value may reach the LoD2 and DOP40 products.
    untagged = tmp_path / "untagged"
    (raw / "osm.json").write_text(plain, encoding="utf-8")
    build(raw, untagged, untagged / "tables")
    assert (
        json.loads(
            gzip.decompress((untagged / manifest["files"]["buildingAppearance"]).read_bytes())
        )["rows"]
        == {}
    )
    for name in ("buildings.glb.gz", "collision.bin.gz"):
        assert (out / name).read_bytes() == (untagged / name).read_bytes()
    shapes = (tables / "building-shape.json.gz").read_bytes()
    assert shapes == (untagged / "tables/building-shape.json.gz").read_bytes()
    defaults = manifest["buildingAppearance"]
    assert defaults["profileByType"]["house"] == "residential"
    assert defaults["profiles"]["residential"] == {
        "wallColour": "#ebdfcb",
        "wallMaterial": "plaster",
        "roofColour": "#935f50",
        "roofMaterial": "roof_tiles",
    }


def test_build_writes_sampled_and_fallback_roof_colours_per_building(raw, tmp_path, monkeypatch):
    from pipeline.__main__ import build

    root = ET.Element("CityModel")
    building(root, 0)
    building(root, 12.5)
    ET.ElementTree(root).write(raw / "lod2" / "tile.gml", encoding="utf-8")
    # 5 m pixels with centres at 2.5 m (mod 5). Each inset roof face of the first house holds a
    # centre. The inset faces of the second house, 12.5 m east, lie between the centres.
    sky = np.array([64, 128, 192])[:, None, None] * np.ones((3, 480, 480))
    raster(raw / "dop40" / "tile.tif", sky, "uint8", size=480, res=5)
    monkeypatch.setattr("pipeline.__main__.compress", lambda model: model)
    build(raw, tmp_path / "world")

    model = tmp_path / "buildings.glb"
    model.write_bytes(gzip.decompress((tmp_path / "world" / "buildings.glb.gz").read_bytes()))
    document, binary = glb(model)
    roofs = document["meshes"][0]["primitives"][1]
    assert document["materials"][roofs["material"]]["name"] == "Roofs"
    keys = accessor(document, binary, roofs["attributes"]["_BUILDING"], "<f4")
    colours = accessor(document, binary, roofs["attributes"]["COLOR_0"], "4u1")
    seen = {}
    for key, colour in zip(keys, colours, strict=True):
        if colour[3] != 253:
            seen.setdefault(int(key), set()).add(tuple(colour))
    assert seen == {
        seed("0"): {(13, 55, 134, 255)},
        seed("12.5"): {(55, 55, 55, 254)},
    }


@pytest.mark.parametrize("with_alkis", [False, True])
def test_manifest_credits_every_input_dataset(raw, tmp_path, with_alkis):
    from shapely.geometry import box

    from pipeline.__main__ import build
    from tests.pipeline.test_alkis import district_archive

    if with_alkis:
        districts = raw / "alkis"
        districts.mkdir()
        district_archive(
            districts / "tn_09162.zip", [("Straßenverkehr", "", [box(-50, -9, 50, -1).exterior])]
        )
        district_archive(districts / "tn_09184.zip", [])

    out = tmp_path / "world"
    build(raw, out)
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["attribution"] == [
        {
            "what": dataset,
            "text": (
                "Datenquelle: Bayerische Vermessungsverwaltung – "
                "www.geodaten.bayern.de, CC BY 4.0, verändert"
            ),
            "licence": "CC BY 4.0",
            "url": "https://www.geodaten.bayern.de",
        }
        for dataset in (
            "LoD2 buildings",
            "DGM1 terrain",
            "DOP40 ground and roof colours",
            "Einzelbäume",
        )
    ] + [
        {
            "what": (
                "Roads, sidewalks, kerbs, street spawn points, tree placement and species, "
                "land-class mask, "
                "street names and sign positions, street life, the sports ground, "
                "and the lane and footpath graph"
            ),
            "text": "© OpenStreetMap contributors, available under the ODbL",
            "licence": "ODbL 1.0",
            "url": "https://www.openstreetmap.org/copyright",
        },
        {
            "what": "Building appearance tags",
            "text": "© OpenStreetMap contributors, available under the ODbL",
            "licence": "ODbL 1.0",
            "url": "https://www.openstreetmap.org/copyright",
            "data": "building-appearance-osm.json.gz",
        },
    ] + (
        [
            {
                "what": "ALKIS Tatsächliche Nutzung",
                "text": "Bayerische Vermessungsverwaltung, verändert",
                "licence": "CC BY 4.0",
                "url": "https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=tatsaechlichenutzung",
            },
        ]
        if with_alkis
        else []
    )
    if with_alkis:
        header, _, _ = decode(gzip.decompress((out / manifest["files"]["roads"]).read_bytes()))
        assert header["stats"]["carriagewayM2"] == 580
        assert header["stats"]["vergeM2"] == 220
    assert (
        manifest["pipelineVersion"]
        == (Path(__file__).resolve().parents[2] / "VERSION").read_text(encoding="utf-8").strip()
    )
    assert manifest["sourceDates"] == {
        "dgm1": "2022-02-23",
        "dop40": "2024-08-24",
    }


def test_build_rejects_a_world_at_the_size_limit_before_writing(raw, tmp_path, monkeypatch):
    from pipeline import __main__ as main

    fits = tmp_path / "fits"
    main.build(raw, fits)
    size = sum(path.stat().st_size for path in fits.rglob("*") if path.is_file())
    monkeypatch.setattr(main, "WORLD_MAX_BYTES", size)
    out = tmp_path / "world"
    with pytest.raises(ValueError, match=f"^World output is {size:,} bytes. Keep it under"):
        main.build(raw, out)
    assert not out.exists()


def test_manifest_reads_lod2_tile_tree_layer_and_osm_download_dates(raw, tmp_path):
    from pipeline.__main__ import build

    lod2 = raw / "lod2" / "tile.gml"
    # The test parses the GML fixture it wrote itself.
    model = ET.parse(lod2)  # noqa: S314
    ET.SubElement(model.getroot(), "creationDate").text = "2026-01-03"
    model.write(lod2, encoding="utf-8")
    with closing(sqlite3.connect(raw / "trees" / "124028_baeume.gpkg")) as con, con:
        con.execute("CREATE TABLE gpkg_contents (table_name, data_type, last_change)")
        con.executemany(
            "INSERT INTO gpkg_contents VALUES (?, ?, ?)",
            [
                ("5332_trees", "features", "2025-02-13T08:00:32.900Z"),
                ("5333_trees", "features", "2025-02-13T17:52:27.630Z"),
                ("unrelated", "features", "2024-06-15T00:00:00Z"),
            ],
        )
    osm_path = raw / "osm.json"
    osm = json.loads(osm_path.read_text(encoding="utf-8"))
    osm["downloaded_at"] = "2026-12-15T00:01:00Z"
    osm_path.write_text(json.dumps(osm), encoding="utf-8")
    out = tmp_path / "world"
    build(raw, out)
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["sourceDates"] == {
        "lod2": "2026-01-03",
        "dgm1": "2022-02-23",
        "dop40": "2024-08-24",
        "trees": "2025-02-13",
        "osm": "2026-12-15",
    }


@pytest.mark.parametrize(
    ("values", "expected"),
    [
        ([], None),
        (["2024-08-24", None], None),
        ([123], None),
        (["2024-02-30"], None),
        (["2024-08-24", "2024-08-25"], None),
        (["2024-08-24", "2024-08-24"], "2024-08-24"),
    ],
)
def test_common_date_requires_matching_valid_dates(values, expected):
    from pipeline.source_dates import common_date

    assert common_date(values, "%Y-%m-%d") == expected


def write_wide_area(raw):
    """Ground, photo, houses and trees that reach to a second circle in the west."""
    # A 50 m source grid covers the rectangle. Its eastward slope distinguishes the origins.
    heights = np.broadcast_to(np.linspace(530, 550, 76), (56, 76)).astype("float32")
    for folder, data in [
        ("dgm1", heights[None]),
        ("dop40", np.full((3, 56, 76), 128, dtype="uint8")),
    ]:
        with rasterio.open(
            raw / folder / "tile.tif",
            "w",
            driver="GTiff",
            width=76,
            height=56,
            count=len(data),
            dtype=data.dtype,
            crs="EPSG:25832",
            transform=from_origin(E - 2600, N + 1150, 50, 50),
        ) as dataset:
            dataset.write(data)
    root = ET.Element("CityModel")
    for offset in (0, 1100, -1456):
        building(root, offset)
    ET.ElementTree(root).write(raw / "lod2" / "tile.gml", encoding="utf-8")
    with closing(sqlite3.connect(raw / "trees" / "124028_baeume.gpkg")) as con, con:
        con.execute(
            'INSERT INTO "5332_trees" VALUES (4, ?, 4, 530, 10)', (point(E - 1456, N - 474),)
        )
        con.execute(
            'INSERT INTO "rtree_5332_trees_geom" VALUES (4, ?, ?, ?, ?)',
            (E - 1456, E - 1456, N - 474, N - 474),
        )


def test_build_rectangular_world_from_two_circles(raw, tmp_path, monkeypatch):
    import pipeline
    from pipeline.__main__ import build
    from pipeline.rasters import terrain
    from pipeline.roads import Ground

    monkeypatch.setattr(pipeline, "CIRCLES", (pipeline.START_CIRCLE, (-1456, 474, 1000)))
    write_wide_area(raw)
    out = tmp_path / "area"
    build(raw, out)
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["area"]["circles"] == [[0, 0, 1000], [-1456, 474, 1000]]
    assert manifest["counts"] == {"buildings": 2, "trees": 3, "signs": 0, "lanes": 4}
    assert manifest["groundTiles"]["xMin"] == -2556
    assert len(manifest["groundTiles"]["files"]) == 48
    ground = terrain(raw / "dgm1")
    assert ground.grid.shape == (1338, 1829)
    assert ground.height(-1456, 474) == 5.97
    assert Ground.of(ground).heights([-1456], [474]).tolist() == [5.97]
    assert struct.unpack_from("<hhH", (out / "trees.bin").read_bytes(), 12) == (-14560, 4740, 1000)


def test_the_third_circle_brings_its_house_last_and_the_sports_ground(raw, tmp_path, monkeypatch):
    # REQ-069. The middle of the pitch goes into the manifest: the game loads the file near it.
    from shapely.geometry import box

    import pipeline
    from pipeline.__main__ import build
    from pipeline.sports import SportsGround, Surface

    circles = (pipeline.START_CIRCLE, (0, 474, 1000), (-1456, 0, 1000))
    monkeypatch.setattr(pipeline, "CIRCLES", circles)
    pitch = SportsGround((Surface("turf", box(-30, -20, -10, 21)),), {"goals": [[-30, 0, 0, 5]]})
    monkeypatch.setattr("pipeline.__main__.sports_ground", lambda _: pitch)
    write_wide_area(raw)
    out = tmp_path / "area"
    build(raw, out)
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["area"]["circles"] == [list(circle) for circle in circles]
    assert manifest["counts"]["buildings"] == 2
    assert manifest["files"]["sports"] == "sports.bin"
    assert manifest["sports"] == {"x": -20, "z": 0}
    assert (out / "sports.bin").read_bytes()[:4] == b"RDS1"
    street_life = json.loads((out / "streetlife.json").read_text(encoding="utf-8"))
    assert street_life["goals"] == [[-30, 0, 0, 5]]
    # The outline of the house in the west follows that of the old one: x of its first corner.
    outlines = gzip.decompress((out / "collision.bin.gz").read_bytes())
    (corners,) = struct.unpack_from("<H", outlines, 4)
    second = 6 + 8 * corners
    assert struct.unpack_from("<f", outlines, 6)[0] > -1000
    assert struct.unpack_from("<f", outlines, second + 2)[0] < -1000
