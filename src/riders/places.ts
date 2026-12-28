// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where people wait at a bus stop, how they get to a door of the bus, and how those who got off find
 * the paths of the walkers (REQ-090). The search takes some time, so it is made ahead, stop by stop.
 * Pure.
 */
import { bus as BUS } from "../car/busSpec";
import type { Steps } from "../guard/steps";
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "../npc/graph";
import { apart, findFootpath, lineIsOpen, type Spot } from "../police/footpath";
import type { RoadSurface } from "../roads/height";
import { berthAt, doorSpot, type Door, type Stop } from "./stops";
import { WAIT } from "./waves";

/** Lengths in metres; first guesses for the owner to judge (A-90). */
export const PLACES = {
  /** Half the side of the free square around somebody who stands, and who walks. */
  stand: 0.35,
  walk: 0.3,
  apart: 0.75,
  /** From the middle of each lane. */
  lane: 1.8,
  /** People get in from here, so far beside the bus. */
  beside: 0.45,
  /** The longest way back to the paths, from the stop. */
  out: 40,
} as const;

/** Rows away from the road, and places along it: first beside the shelter and the pole, then there. */
const ROWS = [0.1, 0.8, -0.5, 1.5, 2.2];
const ALONG = [-2, -2.8, -3.6, 2.9, 3.7, -4.4, 4.5, -1.1, 0, 1.1, -5.2, 5.3, -6, 6.1];
/** Lanes farther than this from a stop do not matter to its places. */
const AROUND = 12;
/** One place on a path in each metre. */
const PATH_STEP = 1;
/** The search rests after about so many questions about lanes or about the ground (REQ-073). */
const PER_STEP = 1000;

export interface PlaceWorld {
  readonly graph: RoadGraph;
  /** True when no wall, tree, post or fence is in the square of this half side around (x, z). */
  readonly free: (x: number, z: number, half: number) => boolean;
  readonly surfaceAt: (x: number, z: number) => RoadSurface;
}

/** From a place near the stop straight to a path: `t` metres along this edge from its first end. */
export interface WayOut {
  readonly way: readonly Spot[];
  readonly edge: number;
  readonly t: number;
}

export interface StopPlaces {
  /** At most WAIT.most; none at a stop without a lane or without a way out. */
  readonly waiting: readonly Spot[];
  /**
   * Undefined when no way leads to the paths without crossing a carriageway. Such a stop has no
   * guests at all: nobody waits, gets on or gets off there (A-90).
   */
  readonly out: WayOut | undefined;
}

/** True where the bus, and `margin` metres around it, covers the ground. */
export function touchesBus(bus: Pose, x: number, z: number, margin: number): boolean {
  const [sin, cos] = [Math.sin(bus.heading), Math.cos(bus.heading)];
  const [dx, dz] = [x - bus.x, z - bus.z];
  return (
    Math.abs(dx * sin + dz * cos) < BUS.length / 2 + margin &&
    Math.abs(dx * cos - dz * sin) < BUS.width / 2 + margin
  );
}

/** The way to the front door, or to the middle one when no way leads there. */
export function wayToDoor(
  { free }: Pick<PlaceWorld, "free">,
  bus: Pose,
  from: Spot,
  usable: readonly [boolean, boolean] = [true, true],
): { readonly door: Door; readonly way: readonly Spot[] } | undefined {
  const isFree = (x: number, z: number) =>
    !touchesBus(bus, x, z, PLACES.walk) && free(x, z, PLACES.walk);
  for (const door of [0, 1] as const) {
    const way = usable[door] && findFootpath(from, doorSpot(bus, door, PLACES.beside), isFree);
    if (way) return { door, way };
  }
  return undefined;
}

/** The places in the rows at a stop, `side` metres along the road and `back` away from it. */
function rowsAt({ x, z, road }: Stop): Spot[] {
  const [sin, cos] = [Math.sin(road), Math.cos(road)];
  return ROWS.flatMap((back) =>
    ALONG.map((side) => ({ x: x + side * sin - back * cos, z: z + side * cos + back * sin })),
  );
}

const gapTo = (lane: Lane, { x, z }: Spot) =>
  apart(lanePose(lane, nearestOnLane(lane, x, z).s), { x, z });

/** Where people wait: beside each other, clear of the lanes, and with a way to a door. */
function* waitingAt(world: PlaceWorld, stop: Stop, bus: Pose): Steps<Spot[]> {
  const lanes: Lane[] = [];
  for (const [index, lane] of world.graph.lanes.entries()) {
    if (gapTo(lane, stop) < AROUND) lanes.push(lane);
    if (index % PER_STEP === PER_STEP - 1) yield;
  }
  yield;
  const waiting: Spot[] = [];
  for (const spot of rowsAt(stop)) {
    const { x, z } = spot;
    if (waiting.length === WAIT.most) break;
    if (waiting.some((other) => apart(other, spot) < PLACES.apart)) continue;
    if (world.surfaceAt(x, z) === "carriageway" || !world.free(x, z, PLACES.stand)) continue;
    if (lanes.some((lane) => gapTo(lane, spot) < PLACES.lane)) continue;
    if (wayToDoor(world, bus, spot)) waiting.push(spot);
    yield;
  }
  return waiting;
}

export interface PathSpot extends Spot {
  readonly edge: number;
  readonly t: number;
}

/** The places on the paths at most `out` metres from a stop or another place, crossings left out. */
export function pathsAround(
  { xs, zs, edges }: RoadGraph["walk"],
  stop: Spot,
  out: number = PLACES.out,
): PathSpot[] {
  return edges.flatMap(({ a, b, crossing, length }, edge) => {
    const start = { x: xs[a] as number, z: zs[a] as number };
    if (crossing || length === 0 || apart(start, stop) > out + length) return [];
    const [dx, dz] = [
      ((xs[b] as number) - start.x) / length,
      ((zs[b] as number) - start.z) / length,
    ];
    return Array.from({ length: Math.floor(length / PATH_STEP) + 1 }, (_, i): PathSpot => {
      const t = i * PATH_STEP;
      return { x: start.x + dx * t, z: start.z + dz * t, edge, t };
    }).filter((spot) => apart(spot, stop) <= out);
  });
}

/**
 * The shortest way to a path that begins at one of the places around `stop`, over no carriageway.
 * With `reaches` only the places count from where that is true.
 */
export function* wayFrom(
  world: PlaceWorld,
  stop: Spot,
  places: readonly Spot[],
  reaches?: (from: Spot) => boolean,
): Steps<WayOut | undefined> {
  let asked = 0;
  const isFree = (x: number, z: number) => {
    asked += 1;
    return world.surfaceAt(x, z) !== "carriageway" && world.free(x, z, PLACES.walk);
  };
  const paths = pathsAround(world.graph.walk, stop);
  let least: number = PLACES.out;
  let best: WayOut | undefined;
  for (const from of places) {
    const before = apart(stop, from);
    if (before >= least || !isFree(from.x, from.z)) continue;
    const isReached = !reaches || reaches(from);
    yield;
    if (!isReached) continue;
    const ways = paths
      .map((to) => ({ to, long: before + apart(from, to) }))
      .filter(({ long }) => long < least)
      .sort((a, b) => a.long - b.long);
    for (const { to, long } of ways) {
      if (asked >= PER_STEP) {
        asked = 0;
        yield;
      }
      if (!lineIsOpen(from, to, isFree)) continue;
      const { x, z, edge, t } = to;
      least = long;
      best = { way: [from, { x, z }], edge, t };
      break;
    }
  }
  return best;
}

/**
 * The places of all stops, in the order of the stops; those near `start` are done first. `ready`
 * hears of each stop at once.
 */
export function* findPlaces(
  world: PlaceWorld,
  stops: readonly Stop[],
  start: Spot,
  ready?: (stop: number, places: StopPlaces) => void,
): Steps<readonly StopPlaces[]> {
  const found: StopPlaces[] = [];
  const order = stops
    .map((stop, index) => ({ stop, index, away: apart(stop, start) }))
    .sort((a, b) => a.away - b.away);
  for (const { stop, index } of order) {
    const bus = stop.berth && berthAt(stop.berth);
    const reaches = bus && ((from: Spot) => wayToDoor(world, bus, from) !== undefined);
    const out = yield* wayFrom(world, stop, rowsAt(stop), reaches);
    const waiting = bus && out ? yield* waitingAt(world, stop, bus) : [];
    found[index] = { waiting, out };
    ready?.(index, { waiting, out });
    yield;
  }
  return found;
}
