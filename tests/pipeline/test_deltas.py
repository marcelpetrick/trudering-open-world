# SPDX-License-Identifier: GPL-3.0-or-later
"""REQ-073: 16-bit numbers as differences, low and high bytes apart (src/deltas.ts undoes it)."""

import numpy as np
import pytest

from pipeline.deltas import pack_deltas, unpack_deltas
from pipeline.rasters import Terrain, unpack_terrain


def test_steps_lose_their_sign_and_low_bytes_come_first():
    # 5, 3, 3 and 700 are the steps +5, -2, 0 and +697: 10, 3, 0 and 1394 without a sign.
    packed = pack_deltas(np.array([5, 3, 3, 700], "<u2"))
    assert packed == bytes([10, 3, 0, 1394 & 255, 0, 0, 0, 1394 >> 8])


def test_each_column_of_a_table_starts_at_zero():
    assert pack_deltas(np.array([[1, 4], [2, 3]], "<i2")) == bytes([2, 2, 0, 0, 8, 1, 0, 0])


@pytest.mark.parametrize("dtype", ["<i2", "<u2"])
def test_every_number_comes_back(dtype):
    limits = np.iinfo(dtype)
    rng = np.random.default_rng(1)
    table = rng.integers(limits.min, limits.max, (500, 3), dtype, endpoint=True)
    table[:4, 0] = [limits.min, limits.max, 0, limits.min]
    packed = pack_deltas(table)
    assert len(packed) == table.nbytes
    np.testing.assert_array_equal(unpack_deltas(b"xx" + packed, 2, 500, 3).astype(dtype), table)


def test_the_terrain_stores_steps_to_the_east_of_steps_to_the_south():
    grid = np.array([[100, -200, 300], [500, 900, 700]], "<i2")
    data = Terrain(523, grid).packed()
    # South: 100, -200, 300, 400, 1100, 400. East of that: 100, -300, 500, 100, 700, -700.
    unsigned = [200, 599, 1000, 200, 1400, 1399]
    assert data == b"TER2" + bytes(v & 255 for v in unsigned) + bytes(v >> 8 for v in unsigned)
    np.testing.assert_array_equal(unpack_terrain(data, 3, 2), grid)


def test_a_terrain_file_without_differences_is_refused():
    with pytest.raises(ValueError, match="Not a terrain file of format TER2"):
        unpack_terrain(bytes(12), 3, 2)


def test_an_empty_table_has_no_bytes():
    assert pack_deltas(np.empty((0, 3), "<u2")) == b""
    assert unpack_deltas(b"", 0, 0, 3).shape == (0, 3)
