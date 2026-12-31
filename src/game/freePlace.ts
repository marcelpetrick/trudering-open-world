// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The nearest free place for a vehicle that has no room where it should stand (REQ-058, REQ-071). It
 * looks in rings that grow outwards and on the lanes of the streets. A place that leads nowhere, or
 * behind a wall, counts as if it were farther away, so the nearest good one wins. Far out only the
 * lanes count. One try is one step, so a long search takes several pictures (REQ-073). Pure.
 */
import { tallThings, type CarCollisionGrid } from "../car/collision";
import type { Steps } from "../guard/steps";
import { lanePose, type Lane, type Pose } from "../npc/graph";
import type { Roads } from "../police/route";
import { clearOfBoxes, clearOfWalls, swept, type Solid } from "../police/space";
import { isDry, isOffTracks } from "./keepOff";
import type { Circle } from "./worldArea";

/** What one place costs more than another one, in metres of way. */
export const COSTS = {
  /** It is behind a wall or a fence, seen from where the vehicle should stand. */
  behind: 12,
  /** It is off the street, and the vehicle should stand on one: not in the front garden. */
  offStreet: 8,
  /** It stands across the street, or at another angle to it. */
  askew: 3,
  /** A house or a tree is between the vehicle and the camera behind it. */
  hidden: 5,
  /** The vehicle cannot drive straight off, ahead or back. */
  stuck: 15,
  /** A closed yard: no way out for this vehicle. */
  closed: 60,
} as const;

/** The rings and the lanes in them go so far out (m). After that only the lanes count. */
const RINGS = 60;
/** Metres between two rings, and between two places of one ring or lane. */
const RING = 1.5;
const ALONG = 2;
/** The lanes within this reach (m) come first: most searches need no others. */
const NEAR_LANES = 20;
/** Farther out the places on the lanes come in bands of this width (m), up to the end of the map. */
const BAND = 60;
const FARTHEST = 6000;
/** The turns against the nearest street that are tried: the box is the same the other way round. */
const TURNS = [0, 2, 1, 3].map((eighth) => (eighth * Math.PI) / 4);
/** Room (m) to walls, and to cars and people with the way of the next second. */
const TO_WALLS = 0.2;
const TO_BODIES = 0.3;
const SECONDS = 1;
/** The edge of the map throws a vehicle back from 5 m on (REQ-102); so far (m) it stays inside. */
const INSIDE = 8;
/** The ground rises by at most this share of the length: no ramp and no bank. */
const STEEPEST = 0.12;
const UNEVEN = 0.15;
/** It should be able to drive straight on so far (m). */
const WAY_OUT = 8;
/**
 * The camera is so many half lengths behind the middle: 12 m at the tank, 6 m at the red car. No trunk
 * stands within so many half lengths of the ground between them, so no top of a tree is in the view.
 */
const EYE = 3;
const VIEW = 1.5;
/** Half a cell (m) for a way on foot; a little more than half, so no fence slips between two cells. */
const CELL = 0.51;
/** Half a cell for a vehicle: a gap between posts or walls that is much narrower stops it. */
const WIDEST_CELL = 1;
/** After so many cells it is open ground, and so many steps on foot count as the same side. */
const OPEN_CELLS = 2500;
const FOOT_STEPS = 40;
/** So many cells are one try. */
const CELLS = 8;

export interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface Size {
  /** Half the length and half the width (m). */
  readonly long: number;
  readonly wide: number;
}

export interface FreePlaceWorld {
  readonly roads: Roads;
  readonly lanes: readonly Lane[];
  readonly circles: readonly Circle[];
  /** What a vehicle can run into. */
  readonly grid: () => CarCollisionGrid;
  readonly inHouse: (x: number, z: number) => boolean;
  readonly groundAt: (x: number, z: number) => number;
  readonly onStreet: (x: number, z: number) => boolean;
  /** Ground that something else needs. */
  readonly isTaken: (x: number, z: number) => boolean;
}

export interface Wish {
  /** The place that has no room. */
  readonly from: Spot;
  readonly size: Size;
  /** Cars and people of now. */
  readonly bodies: () => readonly Solid[];
}

const CORNERS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** The place so many metres ahead of a pose, and to its side. */
const beside = ({ x, z, heading }: Pose, ahead: number, aside = 0): Spot => ({
  x: x + ahead * Math.sin(heading) + aside * Math.cos(heading),
  z: z + ahead * Math.cos(heading) - aside * Math.sin(heading),
});

const isInside = (circles: readonly Circle[], x: number, z: number, margin: number) =>
  circles.some(([cx, cz, radius]) => Math.hypot(x - cx, z - cz) <= radius - margin);

/** True when a vehicle stands in nothing fixed at this pose, on dry and level ground. */
export function standsFree(world: FreePlaceWorld, pose: Pose, size: Size): boolean {
  const { x, z } = pose;
  const { long, wide } = size;
  if (!isInside(world.circles, x, z, INSIDE + long)) return false;
  if (!clearOfWalls(world.grid(), pose, TO_WALLS, size)) return false;
  if (!isDry(x, z, Math.hypot(long, wide)) || !(isOffTracks(x, z, long) || world.onStreet(x, z)))
    return false;
  const corners = CORNERS.map(([ahead, aside]) => beside(pose, ahead * long, aside * wide));
  if ([pose, ...corners].some((at) => world.inHouse(at.x, at.z) || world.isTaken(at.x, at.z)))
    return false;
  const heights = corners.map((at) => world.groundAt(at.x, at.z));
  return Math.max(...heights) - Math.min(...heights) <= 2 * STEEPEST * long + UNEVEN;
}

/** True when cars and people leave room for it at this pose, also in the next second. */
export const isClearOf = (bodies: readonly Solid[], pose: Pose, size: Size) =>
  clearOfBoxes(bodies, pose, TO_BODIES, size);
export const soon = (bodies: readonly Solid[]) => bodies.map((body) => swept(body, SECONDS));

/** Cells of 1 m round a place, by their number. */
const WIDTH = 4096;
const cellOf = (at: Spot, from: Spot) =>
  (Math.round(at.x - from.x) + WIDTH / 2) * WIDTH + Math.round(at.z - from.z) + WIDTH / 2;
const ROUND = [-1, 0, 1].flatMap((column) => [-1, 0, 1].map((row) => column * WIDTH + row));

/** Spreads from cell to cell, and never through a wall. */
function createFlood(world: FreePlaceWorld, from: Spot, half: number) {
  const free = new Map<number, boolean>();
  const size = { long: half, wide: half };
  const placeOf = (cell: number): Spot => ({
    x: from.x + Math.floor(cell / WIDTH) - WIDTH / 2,
    z: from.z + (cell % WIDTH) - WIDTH / 2,
  });
  function isFree(cell: number): boolean {
    let known = free.get(cell);
    if (known === undefined) {
      known = clearOfWalls(world.grid(), { ...placeOf(cell), heading: 0 }, 0, size);
      free.set(cell, known);
    }
    return known;
  }
  return {
    isFree,
    placeOf,
    /** The free cells beside some others that nobody has seen yet. */
    *next(cells: readonly number[], seen: Set<number>): Steps<number[]> {
      const found: number[] = [];
      let tried = 0;
      for (const cell of cells)
        for (const side of ROUND) {
          const other = cell + side;
          if (seen.has(other)) continue;
          seen.add(other);
          if (++tried % CELLS === 0) yield;
          if (isFree(other)) found.push(other);
        }
      return found;
    },
  };
}

/** The cells under the middle line of a vehicle: each free one is on its side of every wall. */
function under(pose: Pose, { long }: Size, from: Spot): number[] {
  const cells: number[] = [];
  for (let at = -Math.floor(long); at <= long; at++) cells.push(cellOf(beside(pose, at), from));
  return cells;
}

/** Tells whether a way on foot of a fair length leads to a vehicle. */
function createSide(world: FreePlaceWorld, from: Spot) {
  const flood = createFlood(world, from, CELL);
  const start = cellOf(from, from);
  const reached = new Set([start]);
  const seen = new Set(reached);
  let [rim, steps] = [[start], 0];
  return function* (pose: Pose, size: Size): Steps<boolean> {
    // Between two walls nobody can tell the side.
    if (!flood.isFree(start)) return true;
    const goal = under(pose, size, from);
    const most = Math.min(FOOT_STEPS, 10 + 1.5 * Math.hypot(pose.x - from.x, pose.z - from.z));
    while (!goal.some((cell) => reached.has(cell))) {
      if (steps >= most || rim.length === 0) return false;
      rim = yield* flood.next(rim, seen);
      for (const cell of rim) reached.add(cell);
      steps++;
    }
    return true;
  };
}

/** Tells whether a vehicle gets out: to a street, or at least far away. */
function createWayOut(world: FreePlaceWorld, from: Spot, size: Size) {
  const flood = createFlood(world, from, Math.min(WIDEST_CELL, Math.max(CELL, size.wide * 0.8)));
  const known = new Map<number, boolean>();
  return function* (pose: Pose): Steps<boolean> {
    const start = under(pose, size, from).filter(flood.isFree);
    const seen = new Set(start);
    let open = false;
    for (let rim = start; rim.length > 0 && !open; rim = yield* flood.next(rim, seen)) {
      const answer = rim.map((cell) => known.get(cell)).find((one) => one !== undefined);
      if (answer !== undefined) return answer;
      open =
        seen.size > OPEN_CELLS ||
        rim.some((cell) => {
          const { x, z } = flood.placeOf(cell);
          return world.onStreet(x, z);
        });
    }
    for (const cell of seen) known.set(cell, open);
    return open;
  };
}

/** The places on the lanes between two distances from a place, the nearest first. */
function* onLanes(
  { roads, lanes }: FreePlaceWorld,
  { x, z }: Spot,
  least: number,
  most: number,
): Steps<(Pose & { readonly far: number })[]> {
  const found = [];
  for (const { lane: index, s } of roads.near(x, z, most)) {
    yield;
    const lane = lanes[index] as Lane;
    const first = Math.max(s % ALONG, s - ALONG * Math.ceil(most / ALONG));
    for (let at = first; at <= Math.min(lane.length, s + most); at += ALONG) {
      const pose = lanePose(lane, at);
      const far = Math.hypot(pose.x - x, pose.z - z);
      if (far >= least && far < most) found.push({ ...pose, far });
    }
  }
  return found.sort((a, b) => a.far - b.far);
}

/** The best place within the rings; undefined when nothing fits there. */
function* inRings(world: FreePlaceWorld, { from, size }: Wish, bodies: readonly Solid[]) {
  const street = world.roads.near(from.x, from.z, RINGS)[0]?.heading ?? 0;
  const [isBeside, leadsOut] = [createSide(world, from), createWayOut(world, from, size)];
  const aside = world.onStreet(from.x, from.z) ? COSTS.offStreet : 0;
  let best: { readonly pose: Pose; readonly cost: number } | undefined;
  const isBetter = (cost: number) => cost < (best?.cost ?? Infinity);
  const fits = (pose: Pose) => isClearOf(bodies, pose, size) && standsFree(world, pose, size);
  /** Keeps a place that fits, when it is better than the best one with all that it costs. */
  function* keep(pose: Pose, far: number, isStreet: boolean): Steps<void> {
    let cost = far;
    if (isBetter(cost) && !(yield* isBeside(pose, size))) cost += COSTS.behind;
    if (isBetter(cost) && !isStreet && !(yield* leadsOut(pose))) cost += COSTS.closed;
    if (isBetter(cost)) best = { pose, cost };
  }
  /** True when no house and no tree is where the camera looks at the vehicle from behind. */
  function isSeen(pose: Pose): boolean {
    const [near, eye] = [beside(pose, -2 * size.long), beside(pose, -EYE * size.long)];
    if (world.inHouse(near.x, near.z) || world.inHouse(eye.x, eye.z)) return false;
    const { x, z } = beside(pose, (-(1 + EYE) / 2) * size.long);
    return tallThings(world.grid(), x, z, VIEW * size.long).trees.length === 0;
  }
  /** Turned so that it can drive straight off, with a clear view if possible. */
  function turned({ x, z, heading }: Pose) {
    const ways = [heading, heading + Math.PI]
      .map((ahead) => ({ x, z, heading: ahead }))
      .filter((pose) => {
        const { x, z } = beside(pose, WAY_OUT / 2);
        const way = { long: size.long + WAY_OUT / 2, wide: size.wide };
        return clearOfWalls(world.grid(), { ...pose, x, z }, 0, way);
      });
    const seen = ways.find(isSeen);
    return { pose: seen ?? ways[0], view: seen ? 0 : COSTS.hidden };
  }
  /** A place away from the streets, at the first angle that leads on, else at the first that fits. */
  function* offStreet(x: number, z: number, far: number): Steps<void> {
    if (world.onStreet(x, z)) return;
    // Most places have no room at any angle.
    if (!clearOfWalls(world.grid(), { x, z, heading: 0 }, 0, { long: CELL, wide: CELL })) return;
    let stuck: { readonly pose: Pose; readonly cost: number } | undefined;
    for (const turn of TURNS) {
      const pose = { x, z, heading: street + turn };
      yield;
      if (!fits(pose)) continue;
      const cost = far + aside + (turn === 0 ? 0 : COSTS.askew);
      const { pose: free, view } = turned(pose);
      if (free) {
        yield* keep(free, cost + view, false);
        return;
      }
      stuck ??= { pose, cost: cost + COSTS.stuck };
    }
    if (stuck) yield* keep(stuck.pose, stuck.cost, false);
  }

  let lanes = yield* onLanes(world, from, 0, NEAR_LANES);
  for (let ring = 0; ring < RINGS && isBetter(ring); ring += RING) {
    if (ring >= NEAR_LANES && ring - RING < NEAR_LANES)
      lanes = yield* onLanes(world, from, NEAR_LANES, RINGS);
    for (; (lanes[0]?.far ?? Infinity) < ring + RING; lanes.shift()) {
      const { far, ...pose } = lanes[0] as (typeof lanes)[number];
      yield;
      if (isBetter(far) && fits(pose)) yield* keep(pose, far, true);
    }
    const places = Math.max(1, Math.ceil((2 * Math.PI * ring) / ALONG));
    for (let i = 0; i < places && isBetter(ring); i++) {
      const angle = street + (2 * Math.PI * i) / places;
      yield* offStreet(from.x + ring * Math.sin(angle), from.z + ring * Math.cos(angle), ring);
    }
  }
  return best?.pose;
}

/** The nearest place on a lane beyond the rings. */
function* farOut(world: FreePlaceWorld, { from, size }: Wish, bodies: readonly Solid[]) {
  for (let least = RINGS; least < FARTHEST; least += BAND) {
    const band = world.roads
      .ring(from.x, from.z, least, least + BAND)
      .map(({ ref, at }) => lanePose(world.lanes[ref] as Lane, at))
      .map((pose) => ({ pose, far: Math.hypot(pose.x - from.x, pose.z - from.z) }))
      .sort((a, b) => a.far - b.far);
    yield;
    for (const { pose } of band) {
      yield;
      if (isClearOf(bodies, pose, size) && standsFree(world, pose, size)) return pose;
    }
  }
  return undefined;
}

/**
 * The nearest good place for a vehicle. Undefined only when no lane of the whole map has room, which
 * the real map never has (freePlace.real.test.ts).
 */
export function* freePlace(world: FreePlaceWorld, wish: Wish): Steps<Pose | undefined> {
  for (;;) {
    const bodies = soon(wish.bodies());
    const place = (yield* inRings(world, wish, bodies)) ?? (yield* farOut(world, wish, bodies));
    // Pictures may have passed since the first look.
    if (!place || isClearOf(soon(wish.bodies()), place, wish.size)) return place;
  }
}
