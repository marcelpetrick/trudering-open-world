// SPDX-License-Identifier: GPL-3.0-or-later
// Sorts whole things (trees, pieces of a fence) by square of the map, for the ranges that
// look/ranges.ts draws (REQ-073). look/cells.ts does the same for the triangles of a large mesh.
import type { Box3 } from "three";
import type { CellBox } from "./look/cells";

/**
 * Side of a square in metres. Measured for the far trees with 128, 192 and 256 m, and for the fences
 * with 50, 128 and 200 m: smaller squares leave out hardly more, but each one costs time (docs/perf.md).
 */
const SQUARE = 192;

/** The box of what can stand or lie anywhere: every view sees it. */
export const EVERYWHERE: CellBox = [-1e6, -1e6, -1e6, 1e6, 1e6, 1e6];

export const cellBox = ({ min, max }: Box3) => [...min, ...max] as CellBox;

/** The things of each square that has any. The order within a square stays. */
export function bySquare<T>(
  things: Iterable<T>,
  /** The x and z of a thing in metres. */
  place: (thing: T) => readonly number[],
): T[][] {
  const squares = new Map<string, T[]>();
  for (const thing of things) {
    const key = place(thing)
      .map((side) => Math.floor(side / SQUARE))
      .join();
    const square = squares.get(key);
    if (square) square.push(thing);
    else squares.set(key, [thing]);
  }
  return [...squares.values()];
}
