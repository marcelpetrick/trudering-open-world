# SPDX-License-Identifier: GPL-3.0-or-later
import json
import runpy
import sqlite3
import struct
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

E, N = 700606, 5332274
GML = "http://www.opengis.net/gml"
BLDG = "http://www.opengis.net/citygml/building/1.0"


def raster(path, pixels, dtype, **tags):
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=24,
        height=24,
        count=len(pixels),
        dtype=dtype,
        crs="EPSG:25832",
        transform=from_origin(E - 1200, N + 1200, 100, 100),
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


@pytest.fixture
def raw(tmp_path, request):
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
    street = way([(-50, 5), (50, 5)], highway="residential", name="Turnerstraße")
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


@pytest.mark.parametrize("raw", [False], indirect=True)
def test_build_writes_world(raw, tmp_path, monkeypatch, capsys):
    out = tmp_path / "world"
    monkeypatch.setattr(sys, "argv", ["pipeline", "build", "--raw", str(raw), "--out", str(out)])
    runpy.run_module("pipeline", run_name="__main__")
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["format"] == 1
    assert manifest["crs"] == "EPSG:25832"
    assert manifest["origin"] == {"e": E, "n": N, "h": 530}
    assert (manifest["radius"], manifest["extent"]) == (1000, 1100)
    assert manifest["counts"] == {"buildings": 1, "trees": 2}
    assert "sourceDates" not in manifest
    sizes = capsys.readouterr().out
    assert "1 buildings, 2 trees" in sizes
    assert manifest["files"] == {
        "terrain": "terrain.bin",
        "ground": "ground.webp",
        "buildings": "buildings.glb",
        "trees": "trees.bin",
        "collision": "collision.bin",
    }
    assert manifest["terrain"] == {
        "width": 1101,
        "height": 1101,
        "step": 2,
        "xMin": -1100,
        "zMin": -1100,
        "heightUnit": 0.01,
    }
    for path in out.iterdir():
        assert f"{path.name}: {path.stat().st_size:,} bytes" in sizes

    terrain = np.fromfile(out / "terrain.bin", dtype="<u2").reshape(1101, 1101)
    assert (terrain[0, 0], terrain[550, 550], terrain[-1, -1]) == (50, 1150, 2250)
    with Image.open(out / "ground.webp") as ground:
        assert (ground.format, ground.size) == ("WEBP", (4096, 4096))
        assert ground.getpixel((100, 100)) == (10, 10, 10)
        assert ground.getpixel((4095, 4095)) == pytest.approx((74, 128, 179), abs=2)

    assert list(struct.iter_unpack("<hhHBB", (out / "trees.bin").read_bytes())) == [
        (412, -490, 1234, 1, 0),
        (-440, 300, 800, 0, 0),
    ]
    assert struct.unpack("<IH8f", (out / "collision.bin").read_bytes()) == (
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

    document, binary = glb(out / "buildings.glb")
    (mesh,) = document["meshes"]
    walls, roofs = mesh["primitives"]
    assert set(walls["attributes"]) == {"POSITION"}
    assert set(roofs["attributes"]) == {"POSITION", "COLOR_0"}
    for primitive, count in [(walls, 30), (roofs, 12)]:
        assert document["accessors"][primitive["indices"]]["count"] == count
    roof = accessor(document, binary, roofs["attributes"]["POSITION"], "<3f")
    assert set(map(tuple, roof[roof[:, 1] == 8])) == {(25, 8, -20), (25, 8, -30)}
    assert len(roof) == 8
    color = accessor(document, binary, roofs["attributes"]["COLOR_0"], "4u1")
    assert set(map(tuple, color)) == {(13, 55, 134, 255)}


def test_manifest_credits_every_input_dataset(raw, tmp_path):
    from pipeline.__main__ import build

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
            "what": "Street spawn points and forest extent",
            "text": "© OpenStreetMap contributors, available under the ODbL",
            "licence": "ODbL 1.0",
            "url": "https://www.openstreetmap.org/copyright",
        }
    ]
    assert (
        manifest["pipelineVersion"]
        == (Path(__file__).resolve().parents[2] / "VERSION").read_text(encoding="utf-8").strip()
    )
    assert manifest["sourceDates"] == {
        "dgm1": "2022-02-23",
        "dop40": "2024-08-24",
    }


def test_manifest_reads_lod2_tile_tree_layer_and_osm_download_dates(raw, tmp_path):
    from pipeline.__main__ import build

    lod2 = raw / "lod2" / "tile.gml"
    model = ET.parse(lod2)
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
    "values, expected",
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
