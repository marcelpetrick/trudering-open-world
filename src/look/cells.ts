// SPDX-License-Identifier: GPL-3.0-or-later
// Sorts the triangles of a large mesh by square of the map, so that ranges.ts can leave out the
// squares that the camera does not see (REQ-073). The road worker uses it, so nothing here may
// import Three.js.

/** Low x, y, z and high x, y, z in metres. */
export type CellBox = [number, number, number, number, number, number];

/** A square of the map and its part of the index. */
export interface MeshCell {
  /** The square covers x × size to (x + 1) × size, and the same along z. */
  x: number;
  z: number;
  /** The first value in the index. */
  start: number;
  /** Values of the triangles that are always drawn; those of the small parts come after them. */
  plain: number;
  /** Values that are drawn now. */
  count: number;
  /** Holds all triangles of the square, also where they reach over its edge. */
  box: CellBox;
}

interface Options {
  /** Where the mesh stands: the 16 values of a Three.js matrix. Squares and boxes are placed so. */
  matrix?: ArrayLike<number>;
  /** Tells whether a triangle is a small part, which can be left out far away. */
  isDetail?: (triangle: number) => boolean;
}

/** More squares than any map has in one direction. */
const FAR = 2 ** 20;
const UNMOVED = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A triangle belongs to the square of its middle. The order within a square stays. */
export function sortByCell(
  position: ArrayLike<number>,
  index: ArrayLike<number> | undefined,
  size: number,
  { matrix = UNMOVED, isDetail = () => false }: Options = {},
) {
  const values = index?.length ?? position.length / 3;
  const m = Float64Array.from(matrix);
  const move = (row: number, vertex: number) =>
    (m[row] as number) * (position[3 * vertex] as number) +
    (m[row + 4] as number) * (position[3 * vertex + 1] as number) +
    (m[row + 8] as number) * (position[3 * vertex + 2] as number) +
    (m[row + 12] as number);
  const vertexAt = (value: number) => (index ? (index[value] as number) : value);

  const cells: MeshCell[] = [];
  const known = new Map<number, number>();
  /** The square of each triangle, and whether it is a small part. */
  const cellOf = new Uint32Array(values / 3);
  const small = new Uint8Array(values / 3);
  // The corners of one triangle. This loop runs for a million triangles, so it makes no lists.
  const corners = new Float64Array(9);
  for (let triangle = 0; triangle < cellOf.length; triangle++) {
    let sumX = 0;
    let sumZ = 0;
    for (let k = 0; k < 3; k++) {
      const vertex = vertexAt(3 * triangle + k);
      const x = move(0, vertex);
      const z = move(2, vertex);
      corners[3 * k] = x;
      corners[3 * k + 1] = move(1, vertex);
      corners[3 * k + 2] = z;
      sumX += x;
      sumZ += z;
    }
    const x = Math.floor(sumX / 3 / size);
    const z = Math.floor(sumZ / 3 / size);
    const key = x * FAR + z;
    let at = known.get(key);
    if (at === undefined) {
      at = cells.length;
      known.set(key, at);
      const box: CellBox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      cells.push({ x, z, start: 0, plain: 0, count: 0, box });
    }
    const cell = cells[at] as MeshCell;
    const { box } = cell;
    for (let k = 0; k < 9; k++) {
      const axis = k % 3;
      const value = corners[k] as number;
      if (value < (box[axis] as number)) box[axis] = value;
      if (value > (box[axis + 3] as number)) box[axis + 3] = value;
    }
    cellOf[triangle] = at;
    if (isDetail(triangle)) small[triangle] = 1;
    else cell.plain += 3;
    cell.count += 3;
  }

  let start = 0;
  for (const cell of cells) {
    cell.start = start;
    start += cell.count;
  }
  const nextPlain = Uint32Array.from(cells, (cell) => cell.start);
  const nextSmall = Uint32Array.from(cells, (cell) => cell.start + cell.plain);
  const sorted = new Uint32Array(values);
  for (let triangle = 0; triangle < cellOf.length; triangle++) {
    const at = cellOf[triangle] as number;
    const next = small[triangle] ? nextSmall : nextPlain;
    const to = next[at] as number;
    for (let k = 0; k < 3; k++) sorted[to + k] = vertexAt(3 * triangle + k);
    next[at] = to + 3;
  }
  return { index: sorted, cells };
}
