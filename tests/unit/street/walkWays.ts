// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: how far somebody on foot is from the nearest bicycle: not through the houses, but along the
 * walks. They cross a street where they like. Every 5 m of the walks is one place to ask from.
 */
import type { WalkGraph } from "../../../src/npc/graph";

interface Spot {
  readonly x: number;
  readonly z: number;
}
export interface Asked extends Spot {
  /** From here to the nearest bicycle (m); Infinity where no way leads to one. */
  readonly metres: number;
}

const EVERY = 5;
/** From one side of a street to the other (m). */
const ACROSS = 14;
/** A walk belongs to houses with a front door so near (m). */
const HOUSE = 25;

/** The places in squares of this size (m), and those within `reach` of one. */
function squares<T extends Spot>(items: readonly T[], size: number) {
  const cells = new Map<string, T[]>();
  const at = (value: number) => Math.floor(value / size);
  for (const item of items) {
    const key = `${at(item.x)},${at(item.z)}`;
    cells.set(key, [...(cells.get(key) ?? []), item]);
  }
  return ({ x, z }: Spot, reach: number): T[] => {
    const found: T[] = [];
    for (let i = at(x - reach); i <= at(x + reach); i++)
      for (let j = at(z - reach); j <= at(z + reach); j++)
        for (const item of cells.get(`${i},${j}`) ?? [])
          if (Math.hypot(item.x - x, item.z - z) <= reach) found.push(item);
    return found;
  };
}

/** The places beside the front doors, each with its way to the nearest of the bicycles. */
export function waysToBikes(
  { xs, zs, edges }: Pick<WalkGraph, "xs" | "zs" | "edges">,
  doors: readonly Spot[],
  bikes: readonly Spot[],
): Asked[] {
  const places: { x: number; z: number; metres: number; crossing: boolean }[] = [];
  for (const { a, b, length, crossing } of edges) {
    const [ax, az, bx, bz] = [xs[a], zs[a], xs[b], zs[b]] as [number, number, number, number];
    const count = Math.max(1, Math.round(length / EVERY));
    for (let i = 0; i <= count; i++) {
      const [x, z] = [ax + ((bx - ax) * i) / count, az + ((bz - az) * i) / count];
      places.push({ x, z, metres: Infinity, crossing });
    }
  }
  const near = squares(places, ACROSS);
  const waiting: (typeof places)[] = [];
  const reach = (from: Spot, metres: number) => {
    for (const place of near(from, ACROSS)) {
      const way = metres + Math.hypot(place.x - from.x, place.z - from.z);
      if (way >= place.metres) continue;
      place.metres = way;
      (waiting[Math.floor(way)] ??= []).push(place);
    }
  };
  for (const bike of bikes) reach(bike, 0);
  for (let metres = 0; metres < waiting.length; metres++)
    for (const place of waiting[metres] ?? [])
      if (Math.floor(place.metres) === metres) reach(place, place.metres);
  const doorsNear = squares(doors, HOUSE);
  return places.filter((place) => !place.crossing && doorsNear(place, HOUSE).length > 0);
}

/** Such a share of the places has at most so far to go (m). */
export function wayOf(asked: readonly Asked[], share: number): number {
  const sorted = asked.map(({ metres }) => metres).sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] as number;
}
