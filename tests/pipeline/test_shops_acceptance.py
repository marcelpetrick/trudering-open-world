# SPDX-License-Identifier: GPL-3.0-or-later
"""Acceptance checks on the shipped shops.json (REQ-050)."""

import json
import math
from collections import Counter
from pathlib import Path

import numpy as np
import pytest
from shapely.geometry import LineString, Point, Polygon

from pipeline.shops import SOURCES, connected_lanes, lane_lines, rings
from pipeline.trees import TREE_FIELDS

WORLD = Path(__file__).resolve().parents[2] / "web/public/world/turnerschule"


@pytest.fixture(scope="module")
def manifest():
    return json.loads((WORLD / "manifest.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def files(manifest):
    return {key: (WORLD / manifest["files"][key]).read_bytes() for key in SOURCES}


@pytest.fixture(scope="module")
def houses(files):
    return list(rings(files["collision"]))


@pytest.fixture(scope="module")
def places(manifest):
    document = json.loads((WORLD / manifest["files"]["shops"]).read_text(encoding="utf-8"))
    assert document["format"] == 1
    return document["places"]


def spots(places, key):
    return {place["name"]: Point(place[key]["x"], place[key]["z"]) for place in places}


def test_the_manifest_lists_the_shops(manifest):
    assert manifest["files"]["shops"] == "shops.json"


def test_the_shipped_places_per_kind(places):
    # Map data of 2026-12-14. The schools of the area have no name on the map.
    assert Counter(place["kind"] for place in places) == {
        "bakery": 7,
        "supermarket": 4,
        "pharmacy": 2,
        "car_repair": 7,
    }
    assert len({place["id"] for place in places}) == len(places)
    assert all(place["name"].strip() for place in places)
    names = {(place["kind"], place["name"]) for place in places}
    assert {
        ("bakery", "Kreitmaier"),
        ("supermarket", "Denns BioMarkt"),
        ("car_repair", "B&G Fahrzeugtechnik"),
    } <= names
    assert all(name.endswith("-Apotheke") for kind, name in names if kind == "pharmacy")


def test_places_and_visit_points_lie_inside_the_area(manifest, places):
    circles = manifest["area"]["circles"]
    for place in places:
        for key, margin in ((None, 0), ("visit", 4.9)):
            spot = place[key] if key else place
            depth = max(r - math.dist((spot["x"], spot["z"]), (x, z)) for x, z, r in circles)
            assert depth >= margin, (place["name"], key)


def test_signs_hang_on_a_wall_and_face_away_from_it(places, houses):
    for place in places:
        x, z, heading = place["sign"]["x"], place["sign"]["z"], place["sign"]["heading"]
        ahead = [
            Point(x + step * math.cos(heading), z + step * math.sin(heading))
            for step in (-0.2, 0.2)
        ]
        house = min(houses, key=Point(x, z).distance)
        assert house.exterior.distance(Point(x, z)) <= 0.02, place["name"]
        assert house.contains(ahead[0]), place["name"]
        assert not any(other.contains(ahead[1]) for other in houses), place["name"]


def test_visit_points_are_free_and_in_front_of_the_sign(places, houses, files):
    life = json.loads(files["streetlife"])
    barriers = [item["p"] for item in [*life["fences"], *life["hedges"]]]
    yards = [Polygon(points) for points in barriers if points[0] == points[-1]]
    trees = np.frombuffer(files["trees"], TREE_FIELDS)
    trunks = np.column_stack((trees["x"], trees["z"])) / 10
    parked = np.array(life["parkedCars"])[:, :2]
    signs = spots(places, "sign")
    for name, visit in spots(places, "visit").items():
        # The walker has a radius of 0.3 m and a trunk 0.25 m.
        assert min(house.distance(visit) for house in houses) >= 0.59, name
        assert not any(yard.contains(visit) for yard in yards), name
        assert min(LineString(points).distance(visit) for points in barriers) >= 0.59, name
        at = (visit.x, visit.y)
        assert np.linalg.norm(trunks - at, axis=1).min() >= 0.59, name
        assert np.linalg.norm(parked - at, axis=1).min() >= 2.4, name
        assert signs[name].distance(visit) <= 40.01, name
        # Start at least 0.2 m in front of the wall, so the wall of the sign itself does not count.
        start = LineString([signs[name], visit]).interpolate(0.4)
        sight = LineString([start, visit])
        assert not any(house.intersects(sight) for house in houses), name


def test_a_car_reaches_every_visit_point_from_the_start(manifest, places, files):
    graph = json.loads(files["roadgraph"])
    lanes = lane_lines(graph)
    x, _, z, _ = manifest["spawn"]["player"]
    home = min(range(len(lanes)), key=lambda i: lanes[i].distance(Point(x, z)))
    # The start position itself lies on the street, so the way back home ends beside a lane too.
    assert lanes[home].distance(Point(x, z)) <= 8
    streets = [lanes[i] for i in connected_lanes(graph, home)]
    for name, visit in spots(places, "visit").items():
        assert min(street.distance(visit) for street in streets) <= 8.01, name
