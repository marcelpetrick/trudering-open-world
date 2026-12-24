# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-069. The circle around the Feldbergschule joins without moving what is there already."""

import gzip

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin
from test_build import E, N

import pipeline
from pipeline import rasters
from pipeline.order import order_street_life
from pipeline.shapes import gzip_bytes

HOME = ((0, 0, 1000), (-1456, 474, 1000))
SCHOOL = (-2039, -563, 1000)


def test_the_circle_of_the_school_is_the_third_one():
    assert (*HOME, SCHOOL) == pipeline.CIRCLES
    assert (pipeline.E - 2039, pipeline.N + 563) == (698567, 5332837)
    assert pipeline.inside_area(-2039, -1562)
    assert not pipeline.inside_area(-2039, -1564)


def test_the_bounds_grow_by_whole_ground_patches(monkeypatch):
    # The old corner is (-2556, -1100). A drawn ground patch is 256 m wide, a photo tile 512 m.
    assert pipeline.area_bounds() == (-2556 - 3 * 256, -1100 - 3 * 256, 1100, 1574)
    assert pipeline.tile_origin() == (-2556 - 2 * 512, -1100 - 2 * 512)
    monkeypatch.setattr(pipeline, "CIRCLES", HOME)
    assert pipeline.area_bounds() == (-2556, -1100, 1100, 1574)
    assert pipeline.tile_origin() == (-2556, -1100)


def test_new_objects_follow_the_old_ones_in_their_old_order(monkeypatch):
    # Only the third circle holds the first and the third item. The fourth reaches into the second.
    items = [
        [(-2900, -563)],
        [(5, 0)],
        [(-2039, -900), (-2039, -910)],
        [(-2900, -563), (-1456, 0)],
        [(0, 0)],
    ]
    assert pipeline.home_first(items, lambda item: item) == [items[i] for i in (1, 3, 4, 0, 2)]
    monkeypatch.setattr(pipeline, "CIRCLES", HOME)
    assert pipeline.home_first(items, lambda item: item) == items


def test_every_street_life_list_keeps_the_old_things_first():
    west, home = (-2900.5, -563), (7, 8)
    both = {
        "markings": [{"w": 0.12, "p": [west, west]}, {"w": 0.12, "p": [west, home]}],
        "signals": [{"x": west[0], "z": west[1]}, {"x": 7, "z": 8}],
        "benches": [[*west], [*home]],
        "lamps": [[*west, 1.5], [*home, 1.5]],
        "speedTraps": [],
        # Node numbers have no place; their order stays.
        "signalNodes": [9, 4],
        "signalApproaches": [[9, 0.5, 1], [4, 0.5, 0]],
    }
    ordered = order_street_life(both)
    assert list(ordered) == list(both)
    for key in ("markings", "signals", "benches", "lamps"):
        assert ordered[key] == both[key][::-1]
    for key in ("speedTraps", "signalNodes", "signalApproaches"):
        assert ordered[key] == both[key]


def test_tiles_keep_their_pictures_and_get_new_numbers(monkeypatch):
    asked = []
    photo = rasters.Orthophoto(np.zeros((3, 1, 1)), from_origin(E, N, 1, 1))

    def pixels(bounds, size):
        asked.append((bounds, size))
        return np.zeros((3, size[1], size[0]), dtype="uint8")

    monkeypatch.setattr(photo, "_ground_pixels", pixels)
    monkeypatch.setattr(rasters, "_graded_webp", lambda *_: b"")
    names = [name for name, _ in photo.tiles()]
    grown = dict(zip(names, asked, strict=True))
    # Row by row: the ground around the third circle, and the whole rectangle of the first two.
    columns = [range(2, 4), range(1, 5), range(10), range(10), range(1, 10), *[range(2, 10)] * 3]
    assert names == [f"ground/{i}_{j}.webp" for j, row in enumerate(columns) for i in row]
    asked.clear()
    monkeypatch.setattr(pipeline, "CIRCLES", HOME)
    home = dict(zip([name for name, _ in photo.tiles()], asked, strict=True))
    assert len(home) == 48
    for name, picture in home.items():
        i, j = map(int, name.removeprefix("ground/").removesuffix(".webp").split("_"))
        assert grown[f"ground/{i + 2}_{j + 2}.webp"] == picture


def write_ground(tmp_path, monkeypatch, west_height):
    """Two home circles at 530 m and a later one 500 m to the west at another height."""
    monkeypatch.setattr(pipeline, "CIRCLES", ((0, 0, 1), (2, 0, 1), (-500, 0, 1)))
    folder = tmp_path / "dgm1"
    folder.mkdir()
    heights = np.full((60, 100), 530.0, dtype="float32")
    heights[:, :50] = west_height
    with rasterio.open(
        folder / "tile.tif",
        "w",
        driver="GTiff",
        width=100,
        height=60,
        count=1,
        dtype="float32",
        crs="EPSG:25832",
        transform=from_origin(E - 800, N + 300, 10, 10),
    ) as dataset:
        dataset.write(heights[None])
    return folder


def test_lower_ground_in_the_west_does_not_lift_the_old_ground(tmp_path, monkeypatch):
    ground = rasters.terrain(write_ground(tmp_path, monkeypatch, 526.25))
    assert ground.base == 530
    assert ground.grid.dtype == np.dtype("<i2")
    assert ground.height(0, 0) == 0
    assert ground.height(-500, 0) == -3.75


def test_heights_outside_int16_are_refused(tmp_path, monkeypatch):
    with pytest.raises(ValueError, match="exceeds Int16"):
        rasters.terrain(write_ground(tmp_path, monkeypatch, 200))


def test_packed_files_are_the_same_in_every_build():
    data = b"house" * 1000
    packed = gzip_bytes(data)
    assert gzip.decompress(packed) == data
    assert len(packed) < 100
    # The time and the name of the file are left out.
    assert packed == gzip_bytes(data)
    assert packed[4:8] == bytes(4)
