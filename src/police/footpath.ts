// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The way of an officer on foot (REQ-061): from the door of the police car to the player, round
 * vehicles, walls and trees. A* over squares of 0.4 m, then straight lines where they are free. Pure.
 */
import { createQueue } from "./route";

export interface Spot {
  readonly x: number;
  readonly z: number;
}

/**
 * Side of a square, and the space between two tested places of a straight line (m). An officer is
 * wider than a square, so nothing solid fits between two squares next to each other unseen.
 */
const SQUARE = 0.4;
const PROBE = 0.1;
/** The longest way (m): an officer runs it in 3.3 s. */
export const LONGEST_WAY = 13;
/** Squares looked at in one search at most. */
const MOST = 4000;
const SPAN = 1 << 16;
const NEXT = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => [dx, dz] as const));

export const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** True when every place on the straight line is free. */
export function lineIsOpen(from: Spot, to: Spot, free: (x: number, z: number) => boolean): boolean {
  const pieces = Math.ceil(apart(from, to) / PROBE);
  for (let i = 1; i <= pieces; i++) {
    const t = i / pieces;
    if (!free(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t)) return false;
  }
  return true;
}

export const lengthOf = (way: readonly Spot[]) =>
  way.reduce((sum, spot, i) => sum + apart(spot, way[Math.max(0, i - 1)] as Spot), 0);

/** Which squares are free, kept for all the ways of one scene. */
export type Squares = Map<number, boolean>;

const keyOf = (column: number, row: number) => (column + SPAN) * 2 * SPAN + row + SPAN;
const spotOf = (key: number): Spot => ({
  x: (Math.floor(key / (2 * SPAN)) - SPAN) * SQUARE,
  z: ((key % (2 * SPAN)) - SPAN) * SQUARE,
});

/** The corners of the way with both ends, or undefined when there is none. */
export function findFootpath(
  from: Spot,
  to: Spot,
  free: (x: number, z: number) => boolean,
  squares: Squares = new Map(),
): Spot[] | undefined {
  if (apart(from, to) > LONGEST_WAY || !free(to.x, to.z)) return undefined;
  if (lineIsOpen(from, to, free)) return [from, to];
  const isFree = (key: number) => {
    const known = squares.get(key);
    if (known !== undefined) return known;
    const { x, z } = spotOf(key);
    const now = free(x, z);
    squares.set(key, now);
    return now;
  };
  const home = keyOf(Math.round(from.x / SQUARE), Math.round(from.z / SQUARE));
  const before = new Map<number, number>([[home, home]]);
  const costs = new Map<number, number>([[home, 0]]);
  const open = createQueue();
  open.push(home, 0);
  const done = new Set<number>();
  for (let item = open.pop(); item && done.size < MOST; item = open.pop()) {
    const { ref } = item;
    if (done.has(ref)) continue;
    done.add(ref);
    const here = spotOf(ref);
    if (apart(here, to) <= SQUARE && lineIsOpen(here, to, free)) {
      const way = [to];
      for (let key = ref; key !== home; key = before.get(key) as number) way.push(spotOf(key));
      if (!lineIsOpen(from, way.at(-1) as Spot, free)) way.push(spotOf(home));
      return straighten([...way, from].reverse(), free);
    }
    const [column, row] = [Math.floor(ref / (2 * SPAN)) - SPAN, (ref % (2 * SPAN)) - SPAN];
    for (const [dx, dz] of NEXT) {
      const key = keyOf(column + dx, row + dz);
      const cost = (costs.get(ref) as number) + SQUARE * Math.hypot(dx, dz);
      if (cost >= (costs.get(key) ?? Infinity)) continue;
      const spot = spotOf(key);
      const least = cost + apart(spot, to);
      if (least > LONGEST_WAY || !isFree(key)) continue;
      costs.set(key, cost);
      before.set(key, ref);
      open.push(key, least);
    }
  }
  return undefined;
}

/** Leaves out each corner that a free straight line passes by. */
function straighten(way: readonly Spot[], free: (x: number, z: number) => boolean): Spot[] {
  const corners = [way[0] as Spot];
  for (let at = 0; at < way.length - 1;) {
    let next = way.length - 1;
    while (next > at + 1 && !lineIsOpen(way[at] as Spot, way[next] as Spot, free)) next -= 1;
    corners.push(way[next] as Spot);
    at = next;
  }
  return corners;
}
