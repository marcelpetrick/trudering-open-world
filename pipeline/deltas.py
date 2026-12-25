# SPDX-License-Identifier: GPL-3.0-or-later
"""16-bit numbers as differences from the one before, for files that gzip packs much better.

Neighbours are alike, so the differences are small. Each one loses its sign (0, -1, 1, -2 become
0, 1, 2, 3). Then come all low bytes and after them all high bytes, which are nearly all 0. Nothing
gets lost and no size changes. src/deltas.ts reads this layout; change both together.
"""

import numpy as np
from numpy.typing import NDArray


def pack_deltas(table: NDArray[np.integer]) -> bytes:
    """Pack a list of 16-bit numbers, or a table column by column. Each column starts at 0."""
    packed = bytearray()
    for column in np.atleast_2d(table.T):
        steps = np.diff(column.astype("<u2"), prepend=np.uint16(0)).astype("<i2")
        unsigned = ((steps << 1) ^ (steps >> 15)).astype("<u2")
        packed += (unsigned & 255).astype("u1").tobytes() + (unsigned >> 8).astype("u1").tobytes()
    return bytes(packed)


def unpack_deltas(
    data: bytes | memoryview, offset: int, rows: int, columns: int = 1
) -> NDArray[np.uint16]:
    """The table of pack_deltas at an offset, as numbers without a sign."""
    halves = np.frombuffer(data, "u1", 2 * rows * columns, offset).reshape(columns, 2, rows)
    unsigned = halves[:, 0] | halves[:, 1].astype("<u2") << 8
    steps = (unsigned >> 1) ^ -(unsigned & 1)
    return np.cumsum(steps, axis=1, dtype="<u2").T
