// SPDX-License-Identifier: GPL-3.0-or-later
/** Packs numbers as pipeline/deltas.py does, for test files that src/deltas.ts reads. */
export function packDeltas(table: readonly number[], columns = 1): number[] {
  const all = Array.from({ length: columns }, (_, column) => {
    const values = table.filter((_, index) => index % columns === column);
    const unsigned = values.map((value, row) => {
      const step = ((value - (values[row - 1] ?? 0)) << 16) >> 16;
      return ((step << 1) ^ (step >> 31)) & 0xffff;
    });
    return [...unsigned.map((value) => value & 255), ...unsigned.map((value) => value >> 8)];
  });
  return all.flat();
}
