# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/fetch_osm.py with a fake HTTP layer (no network)."""

import json
import pathlib
import re
import runpy
import sys

import pytest
import requests

from tools import fetch_osm


class FakeResponse:
    def __init__(self, payload, status_error=None):
        self.payload = payload
        self.status_error = status_error

    def raise_for_status(self):
        if self.status_error:
            raise self.status_error

    def json(self):
        return self.payload


@pytest.fixture
def no_sleep(monkeypatch):
    slept = []
    monkeypatch.setattr(fetch_osm.time, "sleep", slept.append)
    return slept


def test_query_uses_bbox():
    # South, west, north, east in degrees. The coordinate transform may change the last digits.
    [bbox] = re.findall(r"\[bbox:([^\]]+)\]", fetch_osm.QUERY)
    assert [float(value) for value in bbox.split(",")] == pytest.approx(
        [48.097611, 11.649865, 48.129931, 11.710847], abs=1e-6
    )


def test_query_fetches_the_road_details_that_are_mapped_apart_from_the_ways():
    # REQ-017: crossing and kerb nodes, and carriageway or sidewalk areas without a
    # highway tag (width rule 1).
    for selector in (
        'node["highway"="crossing"];',
        'node["barrier"];',
        'node["kerb"];',
        'way["area:highway"];',
    ):
        assert selector in fetch_osm.QUERY


def test_query_fetches_unnamed_street_life():
    for selector in (
        'node["highway"="traffic_signals"];',
        'node["highway"="street_lamp"];',
        'node["highway"="bus_stop"];',
        'node["amenity"~"^(bench|waste_basket|bicycle_parking|post_box)$"];',
        'node["barrier"];',
        'way["barrier"];',
        'node["traffic_sign"];',
    ):
        assert selector in fetch_osm.QUERY


def test_main_falls_back_to_next_mirror(tmp_path, monkeypatch, no_sleep, capsys):
    out = tmp_path / "raw" / "osm.json"
    monkeypatch.setattr(fetch_osm, "OUT", out)
    calls = []

    def fake_post(url, data, timeout, headers):
        calls.append(url)
        if len(calls) == 1:
            return FakeResponse(None, requests.HTTPError("502 Bad Gateway"))
        return FakeResponse({"elements": [{"id": 1}, {"id": 2}]})

    monkeypatch.setattr(fetch_osm.requests, "post", fake_post)
    fetch_osm.main()
    assert calls == fetch_osm.ENDPOINTS[:2]
    assert no_sleep == [5]
    assert json.loads(out.read_text(encoding="utf-8")) == {"elements": [{"id": 1}, {"id": 2}]}
    err = capsys.readouterr().err
    assert "failed: 502 Bad Gateway" in err
    assert f"wrote {out} with 2 elements" in err


def test_main_exits_1_when_all_mirrors_fail(tmp_path, monkeypatch, no_sleep):
    monkeypatch.setattr(fetch_osm, "OUT", tmp_path / "osm.json")

    def failing_post(url, data, timeout, headers):
        raise requests.ConnectionError("down")

    monkeypatch.setattr(fetch_osm.requests, "post", failing_post)
    with pytest.raises(SystemExit) as stop:
        fetch_osm.main()
    assert stop.value.code == 1
    assert no_sleep == [5, 5, 5]
    assert not (tmp_path / "osm.json").exists()


def test_script_entry_point(monkeypatch):
    written = []
    monkeypatch.setattr(pathlib.Path, "mkdir", lambda self, **kw: None)
    monkeypatch.setattr(pathlib.Path, "write_text", lambda self, text: written.append(text))
    monkeypatch.setattr(requests, "post", lambda *a, **kw: FakeResponse({"elements": []}))
    monkeypatch.setattr(sys, "argv", ["fetch_osm.py"])
    runpy.run_path(fetch_osm.__file__, run_name="__main__")
    assert written == ['{"elements": []}']
