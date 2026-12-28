// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How many people walk where (REQ-026, A-59): more on main streets and around shops, schools
 * and bus stops, fewer in side streets, and some of them in small groups. Pure functions over
 * the walking paths; the simulation asks them when it fills the ring around the player.
 */
import type { QualitySetting } from "../look/quality";
import type { RoadGraph, WalkEdge } from "./graph";
import { LEVELS } from "./levels";
import { MOST_PEOPLE } from "./places";
import { CAR_RING, MOST_CARS, PEDESTRIAN_RING, walkSlots, type Ring, type Slot } from "./spawn";

/** A place that draws people. */
export interface BusyPlace {
  readonly x: number;
  readonly z: number;
  readonly kind: "shop" | "school" | "busStop";
}

/** A spawn slot with the people it draws; 1 is a full slot in a side street. */
export interface CrowdSlot extends Slot {
  readonly share: number;
}

/** The most people around the player at the start on each quality setting (REQ-091). */
export const PEDESTRIAN_TARGET: Readonly<Record<QualitySetting, number>> = {
  low: LEVELS.low[0].people,
  high: LEVELS.high[0].people,
};
/** Metres of path that a full slot stands for. */
export const SLOT_SPACING = 8;
/** People per share: about one person for every 20 m of path in a side street. */
export const PEOPLE_PER_SHARE = 0.4;
/** A start with up to so many people is as busy as that; a larger crowd is denser everywhere. */
const PLAIN_CROWD = 200;
/** Streets from this limit (m/s) are main streets, up to MAIN_REACH m from their lanes. */
const MAIN_SPEED = 50 / 3.6;
const MAIN_REACH = 25;
const MAIN_SHARE = 3;
/** How far (m) each kind of place draws people, and how busy it is there. */
const PLACES = {
  shop: { reach: 40, share: 4 },
  school: { reach: 70, share: 4 },
  busStop: { reach: 20, share: 3 },
} as const;
/**
 * Lane points are at most this far (m) apart when a place is compared with a lane. Midway
 * between two of them the reach is 0.3 m shorter.
 */
const LANE_STEP = 8;
/** The chances of two and of three people together; the others walk alone. */
export const GROUP_CHANCE = { two: 0.22, three: 0.08 } as const;

/** What the crowd needs to know of a place of shops.json (REQ-050). */
interface Shop {
  readonly kind: string;
  readonly visit: { readonly x: number; readonly z: number };
}

/** The busy places of the map; a workshop draws nobody on foot. */
export function busyPlaces(
  shops: readonly Shop[],
  busStops: readonly { readonly x: number; readonly z: number }[],
): BusyPlace[] {
  return [
    ...shops
      .filter(({ kind }) => kind !== "car_repair")
      .map(({ kind, visit: { x, z } }) => ({
        x,
        z,
        kind: kind === "school" ? ("school" as const) : ("shop" as const),
      })),
    ...busStops.map(({ x, z }) => ({ x, z, kind: "busStop" as const })),
  ];
}

/** What a profiling run asks for, up to the measured range; else the number of the setting. */
function targetOf(search: string, name: string, most: number, usual: number) {
  const query = new URLSearchParams(search);
  const asked = query.has("profile") ? Number(query.get(name)) : 0;
  return Number.isInteger(asked) && asked > 0 && asked <= most ? asked : usual;
}

/** The ring for a quality setting. `?profile&people=N` measures another limit (docs/perf.md). */
export const crowdRing = (quality: QualitySetting, search: string): Ring => ({
  ...PEDESTRIAN_RING,
  target: targetOf(search, "people", MOST_PEOPLE, PEDESTRIAN_TARGET[quality]),
});

/** The same for the traffic, with `?profile&cars=N` (REQ-091). */
export const trafficRing = (quality: QualitySetting, search: string): Ring => ({
  ...CAR_RING,
  target: targetOf(search, "cars", MOST_CARS, LEVELS[quality][0].cars),
});

interface Draw {
  readonly x: number;
  readonly z: number;
  readonly reach: number;
  readonly share: number;
}

/** Points along the main streets, close enough to stand for the whole lane. */
function mainStreets(graph: RoadGraph): Draw[] {
  const points: Draw[] = [];
  for (const lane of graph.lanes) {
    if (lane.junction || lane.speed < MAIN_SPEED - 1e-9) continue;
    const { xs, zs } = lane;
    for (let k = 1; k < xs.length; k++) {
      const [ax, az, bx, bz] = [xs[k - 1], zs[k - 1], xs[k], zs[k]] as [
        number,
        number,
        number,
        number,
      ];
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / LANE_STEP);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const at = { x: ax + (bx - ax) * t, z: az + (bz - az) * t };
        points.push({ ...at, reach: MAIN_REACH, share: MAIN_SHARE });
      }
    }
  }
  return points;
}

/** Edge (m) of the cells that hold the draws. */
const CELL = 25;

/** The share of a full slot at (x, z): the busiest reason nearby counts, 1 without any. */
export function createPlaceShare(graph: RoadGraph, places: readonly BusyPlace[]) {
  // Each draw is in every cell that it reaches, so a look-up reads one cell only.
  const cells = new Map<string, Draw[]>();
  const draws = [
    ...mainStreets(graph),
    ...places.map(({ x, z, kind }) => ({ x, z, ...PLACES[kind] })),
  ];
  const cellOf = (value: number) => Math.floor(value / CELL);
  for (const draw of draws) {
    const { x, z, reach } = draw;
    for (let i = cellOf(x - reach); i <= cellOf(x + reach); i++) {
      for (let k = cellOf(z - reach); k <= cellOf(z + reach); k++) {
        const key = `${i},${k}`;
        const cell = cells.get(key);
        if (cell) cell.push(draw);
        else cells.set(key, [draw]);
      }
    }
  }
  return (x: number, z: number): number => {
    let share = 1;
    for (const draw of cells.get(`${cellOf(x)},${cellOf(z)}`) ?? []) {
      if (draw.share > share && Math.hypot(draw.x - x, draw.z - z) <= draw.reach) {
        share = draw.share;
      }
    }
    return share;
  };
}

/** The spawn slots of the walking paths, each with its share. */
export function crowdSlots(graph: RoadGraph, places: readonly BusyPlace[]): CrowdSlot[] {
  const shareAt = createPlaceShare(graph, places);
  return walkSlots(graph.walk, SLOT_SPACING).map((slot) => {
    // The last slot of a path stands for the rest of it only.
    const rest = (graph.walk.edges[slot.ref] as WalkEdge).length - slot.at;
    return {
      ...slot,
      share: (shareAt(slot.x, slot.z) * Math.min(SLOT_SPACING, rest)) / SLOT_SPACING,
    };
  });
}

/**
 * How busy each walking path is on average, 1 without a reason. People choose their way by it at
 * each corner, or a busy street would soon be as empty as the others.
 */
export function edgeShares(graph: RoadGraph, slots: readonly CrowdSlot[]): Float64Array {
  const { edges } = graph.walk;
  const shares = new Float64Array(edges.length);
  for (const { ref, share } of slots) shares[ref] = (shares[ref] as number) + share * SLOT_SPACING;
  // A crossing has no slots.
  return shares.map((share, ref) => (share > 0 ? share / (edges[ref] as WalkEdge).length : 1));
}

/**
 * How many people the slots of the ring hold, at most `most`. The game began with at most `start`; a
 * higher level brings more people to a quiet street, too, in the same share (REQ-091).
 */
export function crowdSize(slots: readonly CrowdSlot[], most: number, start: number): number {
  let shares = 0;
  for (const { share } of slots) shares += share;
  const density = Math.max(1, most / Math.min(PLAIN_CROWD, start));
  return Math.min(most, Math.ceil(shares * PEOPLE_PER_SHARE * density));
}

/** REQ-091: a person, a group or a car that nobody needs where it is. */
export interface Leaver {
  /** The numbers of all who leave together. */
  readonly ids: readonly number[];
  /** Metres from the player. */
  readonly away: number;
}

/** The numbers of those who leave now: the farthest first, at most `most` and never more than that. */
export function whoLeaves(free: readonly Leaver[], most: number): Set<number> {
  const gone = new Set<number>();
  for (const { ids } of free.toSorted((a, b) => b.away - a.away))
    if (gone.size + ids.length <= most) for (const id of ids) gone.add(id);
  return gone;
}

/** A random slot, busy ones more often; the nearer of two picks, so more are near (x, z). */
export function pickCrowdSlot(
  slots: readonly CrowdSlot[],
  x: number,
  z: number,
  random: () => number,
): CrowdSlot | undefined {
  let shares = 0;
  for (const { share } of slots) shares += share;
  let best: CrowdSlot | undefined;
  let bestDistance = Infinity;
  for (let i = 0; i < 2; i++) {
    let left = random() * shares;
    const slot = slots.find(({ share }) => (left -= share) < 0) ?? slots.at(-1);
    if (!slot) return undefined;
    const distance = Math.hypot(slot.x - x, slot.z - z);
    if (distance < bestDistance) {
      best = slot;
      bestDistance = distance;
    }
  }
  return best;
}

/** How many people walk together. */
export function groupSize(random: () => number): 1 | 2 | 3 {
  const chance = random();
  if (chance < GROUP_CHANCE.three) return 3;
  return chance < GROUP_CHANCE.three + GROUP_CHANCE.two ? 2 : 1;
}

/**
 * Where each person of a group walks: `side` m to the right of the path centre and `back` m
 * behind the first. The second walks beside the first, the third behind them.
 */
export function groupPlaces(size: number, side: number): { side: number; back: number }[] {
  return [
    { side, back: 0 },
    { side: side - 0.8, back: 0 },
    { side: side - 0.4, back: 0.9 },
  ].slice(0, size);
}
