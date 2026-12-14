# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/osm_inventory.py on a small hand-made OSM extract."""

import json
import pathlib
import runpy
import sys

import pytest

from tools import osm_inventory as inv


def pt(lat, lon):
    return {"lat": lat, "lon": lon}


SQUARE = [pt(48.0, 11.0), pt(48.0, 11.001), pt(48.001, 11.001), pt(48.001, 11.0), pt(48.0, 11.0)]
LINE = [pt(48.0, 11.0), pt(48.0, 11.01)]


def way(tags, geometry=SQUARE):
    return {"type": "way", "tags": tags, "geometry": geometry}


def node(tags):
    return {"type": "node", "lat": 48.0, "lon": 11.0, "tags": tags}


def extract():
    names = [f"Schule {chr(ord('A') + i)}" for i in range(16)]
    return {
        "elements": [
            way({"building": "house", "roof:shape": "gabled", "building:levels": "2"}),
            way({"building": "garage"}),
            way({"building:part": "yes"}),
            way(
                {"highway": "residential", "name": "Turnerstraße", "surface": "asphalt"},
                LINE,
            ),
            way({"highway": "footway"}, LINE),
            way({"railway": "rail", "name": "Bahn"}, LINE),
            way({"landuse": "forest", "leaf_type": "needleleaved"}),
            way({"natural": "wood"}),
            way({"landuse": "meadow"}, LINE),
            way({"barrier": "hedge"}, LINE),
            way({"waterway": "stream"}, LINE),
            {"type": "way", "tags": {"building": "yes"}},
            {
                "type": "relation",
                "tags": {"leisure": "park", "building": "yes"},
                "members": [
                    {"role": "outer", "geometry": SQUARE},
                    {"role": "inner", "geometry": SQUARE},
                    {"role": "outer", "geometry": LINE},
                    {"role": "outer"},
                ],
            },
            node({"natural": "tree", "genus": "Pinus", "height": "20"}),
            node({"natural": "tree"}),
            *[node({"amenity": "school", "name": n}) for n in names],
            node({"amenity": "bench", "name": "Bank"}),
            node({"railway": "station", "name": "Trudering"}),
            node({"highway": "bus_stop", "amenity": "school", "name": "Haltestelle"}),
            node({"shop": "bakery", "name": "Bäckerei Ö"}),
        ]
    }


def test_geometry_helpers():
    side_x = 0.001 * inv.M_LON
    side_y = 0.001 * inv.M_LAT
    assert inv.area(SQUARE) == pytest.approx(side_x * side_y, rel=1e-6)
    assert inv.length(LINE) == pytest.approx(0.01 * inv.M_LON, rel=1e-9)
    assert inv.pct(1, 4) == "25.0%"
    assert inv.pct(1, 0) == "-"


def test_main_summarises_the_extract(tmp_path, monkeypatch, capsys):
    raw = tmp_path / "osm.json"
    raw.write_text(json.dumps(extract()), encoding="utf-8")
    monkeypatch.setattr(inv, "RAW", raw)
    assert inv.main() is None
    out = capsys.readouterr().out
    assert out.startswith("elements: 35 (nodes 22, ways 11, relations 1)\n")
    assert "## buildings (ways): 2  + relations: 1" in out
    assert "- roof:shape: 1 (50.0%)" in out
    assert "- building values: house=1, garage=1" in out
    assert "- building:part ways: 1" in out
    assert "## highways: 2 ways, 1.5 km, 1 named streets" in out
    assert "- residential: 1 ways, 0.7 km" in out
    assert "## railway: rail 0.7 km" in out
    assert "- forest: 0.8 ha" in out
    assert "- wood: 0.8 ha" in out
    assert "- park: 0.8 ha" in out
    assert "- footprint area m2: median 8273, p90 8273, max 8273" in out
    assert "## single trees (natural=tree nodes): 2" in out
    assert "- genus: Pinus=1" in out
    assert "- forest leaf_type: needleleaved=1, ?=1" in out
    assert "- hedges: 1, 0.7 km" in out
    assert "- waterways: 1" in out
    assert "- amenity=school (16): Schule A; " in out
    assert "Schule N ..." in out
    assert "- railway=station (1): Trudering" in out
    assert "Haltestelle" not in out
    assert "Bank" not in out


def test_main_without_buildings_has_no_area_line(tmp_path, monkeypatch, capsys):
    raw = tmp_path / "osm.json"
    raw.write_text(json.dumps({"elements": []}), encoding="utf-8")
    monkeypatch.setattr(inv, "RAW", raw)
    inv.main()
    out = capsys.readouterr().out
    assert "footprint area" not in out
    assert "- building:levels: 0 (-)" in out


def test_script_entry_point(monkeypatch, capsys):
    real_read = pathlib.Path.read_text

    def fake_read(self, *args, **kwargs):
        if self.name == "osm.json":
            return json.dumps({"elements": []})
        return real_read(self, *args, **kwargs)

    monkeypatch.setattr(pathlib.Path, "read_text", fake_read)
    monkeypatch.setattr(sys, "argv", ["osm_inventory.py"])
    with pytest.raises(SystemExit) as stop:
        runpy.run_path(inv.__file__, run_name="__main__")
    assert stop.value.code is None
    assert capsys.readouterr().out.startswith("elements: 0 ")
