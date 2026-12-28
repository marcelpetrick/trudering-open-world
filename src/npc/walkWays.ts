// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: where each walking path starts and which way it leads. Every step asks for this several
 * times for each person, so it is worked out once for all paths of a graph.
 */
import type { WalkGraph } from "./graph";

/** The numbers of one way: the start (x, z), the direction (x, z) and the heading (rad). */
const NUMBERS = 5;

let known: WalkGraph | undefined;
let ways = new Float64Array(0);
const older = new WeakMap<WalkGraph, Float64Array<ArrayBuffer>>();

function measure({ xs, zs, edges }: WalkGraph) {
  // The last place is for a path that is not there: it is a point.
  const all = new Float64Array(2 * NUMBERS * (edges.length + 1));
  const write = (at: number, from: number, to: number) => {
    const [ax, az] = [xs[from] ?? 0, zs[from] ?? 0];
    const [dx, dz] = [(xs[to] ?? 0) - ax, (zs[to] ?? 0) - az];
    const length = Math.sqrt(dx * dx + dz * dz) || 1;
    all.set([ax, az, dx / length, dz / length, Math.atan2(dx, dz)], at);
  };
  for (let edge = 0; edge <= edges.length; edge++) {
    const { a, b } = edges[edge] ?? { a: 0, b: 0 };
    write(2 * NUMBERS * edge, a, b);
    write(2 * NUMBERS * edge + NUMBERS, b, a);
  }
  return all;
}

/** All ways of the graph; `wayOf` tells where the numbers of one start. */
export function waysOf(walk: WalkGraph): Float64Array {
  if (walk === known) return ways;
  ways = older.get(walk) ?? measure(walk);
  older.set(walk, ways);
  known = walk;
  return ways;
}

/** The place in `waysOf` of the path `edge`, walked from its vertex a to b, or back. */
export function wayOf({ edges }: WalkGraph, edge: number, forward: boolean): number {
  const at = edge >= 0 && edge < edges.length ? edge : edges.length;
  return 2 * NUMBERS * at + (forward ? 0 : NUMBERS);
}
