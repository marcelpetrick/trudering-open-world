// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The one search for all ways of the guests of the bus (REQ-090): to a door, to their place, to the
 * paths of the walkers. It goes round everything that is there now, over the cheapest ground, and in
 * pieces (REQ-073). There is no way through something solid: then the answer is that there is none.
 * Dijkstra over squares, then straight lines where they cost no more. Pure.
 */
import type { Box } from "../cars/collision";
import type { Steps } from "../guard/steps";
import { apart, type Spot } from "../police/footpath";
import { createQueue } from "../police/route";

/** What a metre costs there: 1 on good ground, more where they go only if they must, else Infinity. */
export type Price = (x: number, z: number) => number;

export interface Walk {
  /** The corners after the start; the last one is the goal. */
  readonly way: readonly Spot[];
  /** Which of the goals it is. */
  readonly goal: number;
}

/**
 * Side of a square (m): first the large ones, and when no way is found the small ones, which find a
 * narrow gap also between the large ones, but only so far around.
 */
export const SQUARES = { large: 0.4, small: 0.2, near: 20 } as const;
/** The space between two tested places of a straight line (m). */
const PROBE = 0.2;
/**
 * Who stands in something, or too near to it, gets out within so many metres. Each of them is
 * this dear, so they take the short way out.
 */
const OUT = 1.2;
const INSIDE = 20;
/** The search rests after so many questions about the ground. */
const PER_PIECE = 200;
/** Sums of shares are not exact. */
const NEARLY = 1e-6;
const NEXT = [-1, 0, 1]
  .flatMap((dx) => [-1, 0, 1].map((dz) => [dx, dz] as const))
  .filter(([dx, dz]) => dx !== 0 || dz !== 0);

/** Tells of each place whether a box, and `margin` metres around it, covers it. */
export function coverOf(box: Box, margin: number): (x: number, z: number) => boolean {
  const [sin, cos] = [Math.sin(box.heading), Math.cos(box.heading)];
  const [long, wide] = [box.halfLength + margin, box.halfWidth + margin];
  return (x, z) => {
    const [dx, dz] = [x - box.x, z - box.z];
    return Math.abs(dx * sin + dz * cos) < long && Math.abs(dx * cos - dz * sin) < wide;
  };
}

/**
 * What the straight line costs; Infinity when something is in the way. Whoever stands in something
 * solid may get out of it when its edge is near, but does not go through it or into it again.
 */
export function lineCost(from: Spot, to: Spot, price: Price): number {
  const long = apart(from, to);
  const pieces = Math.ceil(long / PROBE);
  let sum = 0;
  let isOut = price(from.x, from.z) < Infinity;
  for (let i = 1; i <= pieces; i++) {
    const t = i / pieces;
    const now = price(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
    if (now < Infinity) isOut = true;
    else if (isOut || t * long > OUT) return Infinity;
    sum += now < Infinity ? now : INSIDE;
  }
  return isOut ? (sum * long) / Math.max(1, pieces) : Infinity;
}

/**
 * The cheapest way from a place to one of the goals, at most `within` metres to each side of it.
 * Undefined when there is none.
 */
export function* findWalk(
  from: Spot,
  goals: readonly Spot[],
  price: Price,
  within: number,
): Steps<Walk | undefined> {
  const { large, small, near } = SQUARES;
  const [first, second] = goals;
  if (first && !second && price(first.x, first.z) === Infinity) return undefined;
  return (
    (yield* searchOver(large, from, goals, price, within)) ??
    (yield* searchOver(small, from, goals, price, Math.min(within, near)))
  );
}

function* searchOver(
  square: number,
  from: Spot,
  goals: readonly Spot[],
  price: Price,
  within: number,
): Steps<Walk | undefined> {
  const half = Math.ceil(within / square);
  const side = 2 * half + 1;
  const spotOf = (key: number): Spot => ({
    x: from.x + (Math.floor(key / side) - half) * square,
    z: from.z + ((key % side) - half) * square,
  });
  /** The goals beside each square. */
  const beside = new Map<number, number[]>();
  goals.forEach(({ x, z }, goal) => {
    const [column, row] = [(x - from.x) / square + half, (z - from.z) / square + half];
    for (const a of new Set([Math.floor(column), Math.ceil(column)]))
      for (const b of new Set([Math.floor(row), Math.ceil(row)])) {
        if (Math.min(a, b) < 0 || Math.max(a, b) >= side) continue;
        const key = a * side + b;
        beside.set(key, [...(beside.get(key) ?? []), goal]);
      }
  });
  if (beside.size === 0) return undefined;

  let asked = 0;
  const ask: Price = (x, z) => {
    asked += 1;
    return price(x, z);
  };
  const prices = new Float64Array(side * side);
  const priceOf = (key: number) => {
    if (prices[key] === 0) {
      const { x, z } = spotOf(key);
      prices[key] = ask(x, z);
    }
    return prices[key] as number;
  };
  const costs = new Float64Array(side * side).fill(Infinity);
  const before = new Int32Array(side * side).fill(-1);
  const isDone = new Uint8Array(side * side);
  const open = createQueue();
  const only = goals.length === 1 ? goals[0] : undefined;
  const reach = (key: number, cost: number, by: number) => {
    if (cost >= (costs[key] as number)) return;
    costs[key] = cost;
    before[key] = by;
    open.push(key, only ? cost + apart(spotOf(key), only) : cost);
  };

  const home = half * side + half;
  const around = Math.min(half, Math.round(OUT / square));
  if (priceOf(home) < Infinity) reach(home, 0, -1);
  else
    for (let a = -around; a <= around; a++)
      for (let b = -around; b <= around; b++) {
        const key = home + a * side + b;
        reach(key, lineCost(from, spotOf(key), ask), -1);
      }

  for (let item = open.pop(); item; item = open.pop()) {
    if (asked >= PER_PIECE) {
      asked = 0;
      yield;
    }
    const { ref } = item;
    if (isDone[ref]) continue;
    isDone[ref] = 1;
    const here = spotOf(ref);
    const cost = costs[ref] as number;
    for (const goal of beside.get(ref) ?? []) {
      const last = goals[goal] as Spot;
      const rest = lineCost(here, last, ask);
      if (rest === Infinity) continue;
      const corners = [{ ...last, cost: cost + rest }];
      for (let key = ref; key >= 0; key = before[key] as number)
        corners.push({ ...spotOf(key), cost: costs[key] as number });
      return { way: yield* straighten([...corners, { ...from, cost: 0 }].reverse(), price), goal };
    }
    const [column, row] = [Math.floor(ref / side), ref % side];
    for (const [dx, dz] of NEXT) {
      const [a, b] = [column + dx, row + dz];
      if (Math.min(a, b) < 0 || Math.max(a, b) >= side) continue;
      const key = a * side + b;
      if (isDone[key]) continue;
      const now = priceOf(key);
      if (now === Infinity) continue;
      // Not across the corner of a thing.
      if (dx !== 0 && dz !== 0 && priceOf(a * side + row) + priceOf(column * side + b) === Infinity)
        continue;
      // In a narrow place something thin may stand between two squares.
      if (now > 1 && ask(here.x + (dx * square) / 2, here.z + (dz * square) / 2) === Infinity)
        continue;
      reach(key, cost + square * Math.hypot(dx, dz) * now, ref);
    }
  }
  return undefined;
}

/** Leaves out the corners between two places when the straight line costs no more. */
function* straighten(
  corners: readonly (Spot & { readonly cost: number })[],
  price: Price,
): Steps<Spot[]> {
  const way: Spot[] = [];
  const last = corners.length - 1;
  for (let at = 0; at < last;) {
    const here = corners[at] as (typeof corners)[number];
    let next = last;
    for (; next > at + 1; next = at + Math.ceil((next - at) / 2)) {
      const there = corners[next] as (typeof corners)[number];
      yield;
      if (lineCost(here, there, price) <= there.cost - here.cost + NEARLY) break;
    }
    const { x, z } = corners[next] as Spot;
    way.push({ x, z });
    at = next;
  }
  return way;
}
