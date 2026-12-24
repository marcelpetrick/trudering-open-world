# SPDX-License-Identifier: GPL-3.0-or-later
import io

import numpy as np
import pytest
from PIL import Image
from rasterio.transform import from_origin

from pipeline import E, N, rasters


def test_overview_keeps_the_4096_px_texture_and_detail_tiles_stay_1280_px():
    # Never below the 4096 px overview of world format 1: far ground keeps 0.54 m per pixel.
    assert rasters.GROUND_SIZE == 4096
    assert rasters.GROUND_TILE_PX == 1280


def test_size_budget_rejects_an_equal_or_larger_output():
    from pipeline.__main__ import check_world_size

    # D-019: the world limit is 50 MB, well inside the GitHub Pages limits.
    check_world_size(49_999_999)
    with pytest.raises(ValueError, match="50,000,000 bytes"):
        check_world_size(50_000_000)


def test_ground_tiles_keep_native_resolution_and_overview_grade(monkeypatch):
    west, north = 699506, 5333374
    bounds = (west, north - 600, west + 600, north)
    monkeypatch.setattr(rasters, "projected_bounds", lambda: bounds)
    monkeypatch.setattr(rasters, "tile_origin", lambda: (west - E, N - north))
    monkeypatch.setattr(rasters, "GROUND_SIZE", 600)
    pixels = np.zeros((3, 600, 600), dtype="int16")
    pixels[:, :512, 512:] = 128
    pixels[:, 512:, :512] = 192
    pixels[:, 512:, 512:] = 255
    pixels[:, -8:, -8:] = 64
    photo = rasters.Orthophoto(pixels, from_origin(west, north, 1, 1))

    tiles = dict(photo.tiles())
    assert list(tiles) == [f"ground/{i}_{j}.webp" for j in range(2) for i in range(2)]
    assert tiles == dict(photo.tiles())
    assert (rasters.GROUND_TILE_SIZE, rasters.GROUND_TILE_PX) == (512, 1280)
    with Image.open(io.BytesIO(photo.webp())) as overview:
        for j in range(2):
            for i in range(2):
                with Image.open(io.BytesIO(tiles[f"ground/{i}_{j}.webp"])) as tile:
                    assert (tile.format, tile.size) == ("WEBP", (1280, 1280))
                    expected = overview.getpixel((i * 512 + 20, j * 512 + 20))
                    assert tile.getpixel((50, 50)) == pytest.approx(expected, abs=1)
                    if (i, j) == (1, 1):
                        # The last 360 m of a real edge tile have no source pixels.
                        # Here a dark 8 m corner repeats past both overview edges.
                        expected_edge = overview.getpixel((599, 599))
                        assert tile.getpixel((1250, 1250)) == pytest.approx(expected_edge, abs=1)
