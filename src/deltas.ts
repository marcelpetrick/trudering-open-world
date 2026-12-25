// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: reads 16-bit numbers that the pipeline stores as differences from the one before, because
 * gzip packs them much better (pipeline/deltas.py; change both together). The differences have no
 * sign: 0, 1, 2, 3 mean 0, -1, 1, -2. First come the low bytes of a column, then its high bytes.
 */

/** The numbers of a table of `rows` × `columns`, row by row. The file stays as it is. */
export function readDeltas(
  bytes: Uint8Array,
  offset: number,
  rows: number,
  columns = 1,
): Uint16Array<ArrayBuffer> {
  const count = rows * columns;
  if (offset + 2 * count > bytes.length) throw new Error("The file ends too early.");
  const table = new Uint16Array(count);
  for (let column = 0; column < columns; column++) {
    const low = offset + 2 * rows * column;
    const high = low + rows;
    let value = 0;
    for (let row = 0; row < rows; row++) {
      const step = (bytes[low + row] as number) | ((bytes[high + row] as number) << 8);
      value += (step >>> 1) ^ -(step & 1);
      table[row * columns + column] = value;
      value &= 0xffff;
    }
  }
  return table;
}
