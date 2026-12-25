// SPDX-License-Identifier: GPL-3.0-or-later
import { Matrix4 } from "three";
import { describe, expect, it } from "vitest";
import { sortByCell } from "../../../src/look/cells";

/** A flat triangle of 3 m at (x, z), 1 m above the ground. */
const at = (x: number, z: number) => [x, 1, z, x + 3, 1, z, x, 1, z + 3];

describe("sortByCell", () => {
  it("puts the triangles of a square together and gives each square its part and its box", () => {
    const positions = [...at(10, 10), ...at(110, 10), ...at(20, 30)];
    const { index, cells } = sortByCell(positions, undefined, 100);
    expect([...index]).toEqual([0, 1, 2, 6, 7, 8, 3, 4, 5]);
    expect(cells).toEqual([
      { x: 0, z: 0, start: 0, plain: 6, count: 6, box: [10, 1, 10, 23, 1, 33] },
      { x: 1, z: 0, start: 6, plain: 3, count: 3, box: [110, 1, 10, 113, 1, 13] },
    ]);
  });

  it("keeps the vertices of an indexed mesh", () => {
    // Two triangles share an edge; the second one is in the next square.
    const positions = [98, 0, 0, 98, 0, 3, 104, 0, 0, 104, 0, 3];
    const { index, cells } = sortByCell(positions, [2, 1, 3, 0, 1, 2], 101);
    expect([...index]).toEqual([2, 1, 3, 0, 1, 2]);
    expect(cells.map(({ x, start, count }) => [x, start, count])).toEqual([
      [1, 0, 3],
      [0, 3, 3],
    ]);
  });

  it("goes by the middle of a triangle, also west and north of the origin", () => {
    const { cells } = sortByCell([...at(-3, -3), ...at(-1, -1)], undefined, 50);
    // The middle of the first is at -2, that of the second at exactly 0.
    expect(cells.map(({ x, z }) => [x, z])).toEqual([
      [-1, -1],
      [0, 0],
    ]);
  });

  it("puts the small parts of each square last", () => {
    const positions = [...at(0, 0), ...at(1, 0), ...at(2, 0), ...at(100, 0)];
    const small = (triangle: number) => triangle === 0 || triangle === 3;
    const { index, cells } = sortByCell(positions, undefined, 100, { isDetail: small });
    expect([...index]).toEqual([3, 4, 5, 6, 7, 8, 0, 1, 2, 9, 10, 11]);
    expect(cells.map(({ start, plain, count }) => [start, plain, count])).toEqual([
      [0, 6, 9],
      [9, 0, 3],
    ]);
  });

  it("measures the squares and the boxes where the mesh stands", () => {
    const { elements } = new Matrix4().makeScale(2, 3, 2).setPosition(100, 5, -10);
    const { cells } = sortByCell(at(1, 1), undefined, 50, { matrix: elements });
    expect(cells).toEqual([
      { x: 2, z: -1, start: 0, plain: 3, count: 3, box: [102, 8, -8, 108, 8, -2] },
    ]);
  });

  it("gives nothing for an empty mesh", () => {
    expect(sortByCell([], undefined, 50)).toEqual({ index: new Uint32Array(0), cells: [] });
  });
});
