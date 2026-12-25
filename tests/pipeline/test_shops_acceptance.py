# SPDX-License-Identifier: GPL-3.0-or-later
"""Acceptance checks on the shipped shops.json (REQ-050)."""

import gzip
import json
import math
from collections import Counter
from pathlib import Path

import numpy as np
import pytest
from shapely import STRtree, get_coordinates, polygons, segmentize
from shapely.geometry import LineString, Point, Polygon

from pipeline.roads import POSITION_SCALE, decode
from pipeline.shops import SCHOOLS, SOURCES, connected_lanes, lane_lines, rings
from pipeline.trees import TREE_FIELDS
from pipeline.world_files import unpacked

WORLD = Path(__file__).resolve().parents[2] / "web/public/world/turnerschule"


@pytest.fixture(scope="module")
def manifest():
    return json.loads((WORLD / "manifest.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def files(manifest):
    names = {key: manifest["files"][key] for key in SOURCES}
    return {key: unpacked(name, (WORLD / name).read_bytes()) for key, name in names.items()}


@pytest.fixture(scope="module")
def houses(files):
    return list(rings(files["collision"]))


@pytest.fixture(scope="module")
def places(manifest):
    document = json.loads((WORLD / manifest["files"]["shops"]).read_text(encoding="utf-8"))
    assert document["format"] == 1
    return document["places"]


@pytest.fixture(scope="module")
def pavement(manifest):
    """The triangles of the drawn sidewalks."""
    _, meshes, _ = decode(gzip.decompress((WORLD / manifest["files"]["roads"]).read_bytes()))
    parts = [
        polygons((np.asarray(mesh.tile) + mesh.positions / POSITION_SCALE)[mesh.indices])
        for mesh in meshes
        if mesh.material == "paving"
    ]
    return STRtree(np.concatenate(parts))


def labels(places):
    """The name of each place; a name that two shops share gets the map ID too."""
    names = Counter(place["name"] for place in places)
    return [
        place["name"] if names[place["name"]] == 1 else f"{place['name']} {place['id']}"
        for place in places
    ]


def spots(places, key):
    return {
        label: Point(place[key]["x"], place[key]["z"])
        for label, place in zip(labels(places), places, strict=True)
    }


def test_the_manifest_lists_the_shops(manifest):
    assert manifest["files"]["shops"] == "shops.json"


def test_the_shipped_places_per_kind(places):
    # Map data of 2026-12-14. The schools have no name on the map; their names stand in SCHOOLS.
    assert Counter(place["kind"] for place in places) == {
        "bakery": 16,
        "supermarket": 10,
        "pharmacy": 5,
        "car_repair": 12,
        "school": 3,
    }
    assert {place["id"]: place["name"] for place in places if place["kind"] == "school"} == {
        "way/27597492": "Turnerschule",
        "way/24889597": "Markgrafenschule",
        "node/2661592964": "Feldbergschule",
    }
    assert len({place["id"] for place in places}) == len(places)
    assert all(place["name"].strip() for place in places)
    names = {(place["kind"], place["name"]) for place in places}
    assert {
        ("bakery", "Kreitmaier"),
        ("supermarket", "Denns BioMarkt"),
        ("car_repair", "B&G Fahrzeugtechnik"),
    } <= names
    assert all(name.endswith("Apotheke") for kind, name in names if kind == "pharmacy")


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
    by_hand = {school.name for school in SCHOOLS.values()}
    for name, visit in spots(places, "visit").items():
        # The walker has a radius of 0.3 m and a trunk 0.25 m.
        assert min(house.distance(visit) for house in houses) >= 0.59, name
        assert not any(yard.contains(visit) for yard in yards), name
        assert min(LineString(points).distance(visit) for points in barriers) >= 0.59, name
        at = (visit.x, visit.y)
        assert np.linalg.norm(trunks - at, axis=1).min() >= 0.59, name
        assert np.linalg.norm(parked - at, axis=1).min() >= 2.4, name
        assert signs[name].distance(visit) <= (60.01 if name in by_hand else 40.01), name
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


def test_visit_points_lie_near_the_sign(places):
    signs = spots(places, "sign")
    far = {
        name: round(signs[name].distance(visit), 1)
        for name, visit in spots(places, "visit").items()
        if signs[name].distance(visit) > 15
    }
    # The shortest way over all walls within 15 m of the place, with two exceptions: Rewe has 19.6 m
    # to a yard path without a drawn pavement, and the Turnerschule keeps the wall at its gate.
    assert far == {
        "Bachmeier": 20.1,
        "Traublinger": 38.3,
        "Rewe": 22.0,
        "Nabholz Reifendienste": 15.2,
        "AR": 17.5,
        "Turnerschule": 50.6,
        "Markgrafenschule": 20.4,
        "Feldbergschule": 31.5,
        "Netto": 29.3,
        "Penny way/29088897": 15.4,
        "Backstube Wünsche node/469175393": 33.7,
        "Alnatura Super Natur Markt": 39.6,
        "Friedens-Apotheke": 23.0,
        "Mahag": 31.7,
        "A.T.U": 29.1,
    }


def test_only_workshops_have_their_visit_point_on_a_lane(places, files):
    lanes = lane_lines(json.loads(files["roadgraph"]))
    kinds = dict(zip(labels(places), (place["kind"] for place in places), strict=True))
    signs = spots(places, "sign")
    on_a_lane = set()
    for name, visit in spots(places, "visit").items():
        gap = min(lane.distance(visit) for lane in lanes)
        if kinds[name] == "car_repair" and gap <= 0.01:
            assert signs[name].distance(visit) <= 15, name
            on_a_lane.add(name)
        else:
            assert gap >= 1.5, name
    # The other six have no free lane within 15 m of their sign.
    assert on_a_lane == {
        "Autodienst Vrdoljak",
        "Automobilforum Kuttendreier",
        "Sinan Medinelli",
        "B&G Fahrzeugtechnik",
        "Auto- und Motorradservice Trudering",
        "Mandl & Dreyer GmbH",
    }


def test_the_pavement_in_front_of_an_errand_shop_counts_for_its_checkpoint(places, pavement):
    """A walker reaches the checkpoint within 6 m, so without a step toward the road."""
    checked, apart = 0, []
    for place in places:
        if place["kind"] in {"car_repair", "school"}:
            continue
        sign = np.array([place["sign"]["x"], place["sign"]["z"]])
        front = np.array([math.cos(place["sign"]["heading"]), math.sin(place["sign"]["heading"])])
        near = pavement.query(Point(sign), predicate="dwithin", distance=45)
        points = get_coordinates(segmentize(pavement.geometries[near], 0.5))
        distance = np.linalg.norm(points - sign, axis=1)
        points = points[(points - sign) @ front >= distance / 2]
        nearest = points[np.linalg.norm(points - sign, axis=1).argmin()]
        visit = place["visit"]["x"], place["visit"]["z"]
        if math.dist(nearest, visit) > 6:
            apart.append(place["name"])
        checked += 1
    assert checked == 31
    # The nearest pavement is not free here, so the point lies 14 to 29 m from the sign. The guide
    # leads there. No errand from the start goes this far.
    assert apart == ["Ihle", "Netto", "Friedens-Apotheke"]
