// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where a speed check can stand (REQ-094): a camera and an officer at the edge of a street, and a
 * patrol car before them that can drive off at once. Each session has other places. The game does not
 * use this file yet: that comes with the speed checks (REQ-094). Pure.
 */
import type { CarCollisionGrid } from "../../car/collision";
import { allAtOnce, type Steps } from "../../guard/steps";
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "../../npc/graph";
import { createSlotGrid, slotsInRing, type Slot, type SlotGrid } from "../../npc/spawn";
import type { Rng } from "../../rng";
import { apart, type Spot } from "../footpath";
import { LANE_SPACING } from "../route";
import { clearOfBoxes, clearOfWalls } from "../space";
import { wrapAngle } from "../steer";

/** Lengths in metres; first guesses for the owner to judge (A-94). */
export const CHECKS = {
  /** Places in one session, and the draws until the search gives up. */
  most: 12,
  draws: 600,
  /** So many of them look for the first place, which is near the start of the player's car. */
  firstDraws: 200,
  first: { least: 120, most: 450 },
  between: 500,
  /** The lane is this long, and the gate this far from its ends. */
  lane: { length: 70, before: 40, behind: 30 },
  /** It turns at most this much (rad) from `from` to `to` metres along it, seen from the gate. */
  bend: { most: 0.12, from: -30, to: 34 },
  /** From the middle of the lane to the right, and along it from the gate. */
  camera: { right: 2.6, ahead: 0, path: 0.5 },
  officer: { right: 3.1, ahead: 1.4, path: 0.4 },
  car: { right: 2.8, ahead: -14 },
  /** The car is on its lane after this way, tested in so many places. */
  wayOut: { length: 12, places: 6 },
  busStop: 30,
  parked: 6,
  crossing: 15,
  /** From the gate to a lane that crosses, and from the car to any other lane. */
  crossLane: 14,
  carLane: 2.2,
} as const;

/** Half the side of the ground under the camera or the officer, and the free space around each body. */
const PERSON = { long: 0.35, wide: 0.35 };
const MARGIN = { person: 0.1, car: 0.2, wayOut: 0.05 };
/** The bend is measured in steps of this length. */
const BEND_STEP = 4;
/** The search rests after so many questions about a place on a lane: that takes about 0.5 ms. */
const PER_STEP = 500;
/** Two lanes cross when the sine of their angle is above this; else they run side by side. */
const CROSSES = 0.3;

export interface CheckSite extends Spot {
  readonly lane: number;
  /** The gate, in metres along the lane; (x, z) is its middle. */
  readonly s: number;
  /** Of the lane: 0 faces +z, as for cars. */
  readonly heading: number;
  readonly limit: 30 | 50;
  readonly camera: Spot;
  /** The camera looks here: against the lane, at the traffic that comes. */
  readonly facing: number;
  readonly officer: Spot;
  /** The place on the lane beside the patrol car, which stands CHECKS.car.right to the right of it. */
  readonly car: Slot;
}

export interface SiteWorld {
  readonly graph: RoadGraph;
  /** The collision grid now: what breaks leaves it. */
  readonly grid: () => CarCollisionGrid;
  /** The playable area. */
  readonly contains: (x: number, z: number) => boolean;
  readonly busStops: readonly Spot[];
  readonly parked: readonly Spot[];
}

/** The pose `right` metres to the right of a lane. */
function beside(lane: Lane, s: number, right: number): Pose {
  const { x, z, heading } = lanePose(lane, s);
  return { x: x - Math.cos(heading) * right, z: z + Math.sin(heading) * right, heading };
}

/** Where the patrol car of a check stands. */
export const parkedPose = ({ lanes }: RoadGraph, { car }: CheckSite): Pose =>
  beside(lanes[car.ref] as Lane, car.at, CHECKS.car.right);

type Body = Parameters<typeof clearOfBoxes>[0][number];

/** Free ground under the camera, the officer and the car, and on the way of the car to its lane. */
function groundIsFree(
  { graph, grid }: Pick<SiteWorld, "graph" | "grid">,
  ref: number,
  s: number,
  bodies: readonly Body[],
): boolean {
  const lane = graph.lanes[ref] as Lane;
  const now = grid();
  const { camera, officer, car, wayOut } = CHECKS;
  const isFree = (pose: Pose, margin: number, size?: typeof PERSON) =>
    clearOfWalls(now, pose, margin, size) && clearOfBoxes(bodies, pose, margin, size);
  for (const { right, ahead } of [camera, officer])
    if (!isFree(beside(lane, s + ahead, right), MARGIN.person, PERSON)) return false;
  for (let i = 0; i <= wayOut.places; i++) {
    const share = i / wayOut.places;
    const pose = beside(lane, s + car.ahead + wayOut.length * share, car.right * (1 - share));
    if (!isFree(pose, i === 0 ? MARGIN.car : MARGIN.wayOut)) return false;
  }
  return true;
}

/**
 * True when nothing solid stands at a place now. Ask again before it opens: things move and fall.
 * `bodies` are those that the grid does not know: wrecks, other cars and people.
 */
export const siteIsFree = (
  world: Pick<SiteWorld, "graph" | "grid">,
  site: CheckSite,
  bodies: readonly Body[] = [],
): boolean => groundIsFree(world, site.lane, site.s, bodies);

/** The limit of a lane that is long enough, or undefined when no check stands there. */
function limitOf({ junction, length, speed }: Lane): 30 | 50 | undefined {
  const limit = Math.round(speed * 3.6);
  if (junction || length < CHECKS.lane.length) return undefined;
  return limit === 30 || limit === 50 ? limit : undefined;
}

function isStraight(lane: Lane, s: number, heading: number): boolean {
  const { most, from, to } = CHECKS.bend;
  for (let d: number = from; d <= to; d += BEND_STEP)
    if (Math.abs(wrapAngle(lanePose(lane, s + d).heading - heading)) > most) return false;
  return true;
}

/** Places on all lanes, in parts of PER_STEP. */
type LaneGrids = readonly SlotGrid[];

/** The places on the lanes, also inside junctions: createRoads (police/route.ts) leaves those out. */
function* gridLanes(lanes: readonly Lane[]): Steps<LaneGrids> {
  const grids: SlotGrid[] = [];
  let slots: Slot[] = [];
  for (const [ref, lane] of lanes.entries()) {
    for (let at = 0; at <= lane.length; at += LANE_SPACING) {
      const { x, z } = lanePose(lane, at);
      slots.push({ x, z, ref, at });
      if (slots.length < PER_STEP) continue;
      grids.push(createSlotGrid(slots));
      slots = [];
      yield;
    }
  }
  return [...grids, createSlotGrid(slots)];
}

/** All lanes within `reach` metres of a place, and a few more. */
function lanesNear(grids: LaneGrids, { x, z }: Spot, reach: number): ReadonlySet<number> {
  const max = reach + LANE_SPACING;
  const ring = { min: 0, max, despawn: max, target: 0 };
  return new Set(grids.flatMap((grid) => slotsInRing(grid, x, z, ring).map(({ ref }) => ref)));
}

/** True when no other lane crosses near the gate or passes where the car stands. */
function awayFromLanes(
  { lanes }: RoadGraph,
  grids: LaneGrids,
  own: number,
  gate: Pose,
  car: Spot,
): boolean {
  const reach = Math.max(CHECKS.crossLane, apart(gate, car) + CHECKS.carLane);
  return [...lanesNear(grids, gate, reach)].every((ref) => {
    if (ref === own) return true;
    const lane = lanes[ref] as Lane;
    const toGate = lanePose(lane, nearestOnLane(lane, gate.x, gate.z).s);
    // So far from the gate that it is far from the car too.
    if (apart(toGate, gate) > reach) return true;
    const crosses = Math.abs(Math.sin(toGate.heading - gate.heading)) > CROSSES;
    if (crosses && apart(toGate, gate) < CHECKS.crossLane) return false;
    const toCar = lanePose(lane, nearestOnLane(lane, car.x, car.z).s);
    return apart(toCar, car) >= CHECKS.carLane;
  });
}

/** True when the camera and the officer leave the footpaths free, and no crossing is near. */
function awayFromPaths({ walk }: RoadGraph, gate: Spot, camera: Spot, officer: Spot): boolean {
  const { xs, zs, edges } = walk;
  // The camera and the officer are nearer to the gate than this too. The map has 12,000 edges, so
  // those that are too far to one side go first.
  const isFar = (from: number, to: number, middle: number) =>
    Math.max(from, to) < middle - CHECKS.crossing || Math.min(from, to) > middle + CHECKS.crossing;
  return edges.every(({ a, b, crossing }) => {
    const ax = xs[a] as number;
    const bx = xs[b] as number;
    if (isFar(ax, bx, gate.x)) return true;
    const az = zs[a] as number;
    const bz = zs[b] as number;
    if (isFar(az, bz, gate.z)) return true;
    const [dx, dz] = [bx - ax, bz - az];
    const square = dx * dx + dz * dz || 1;
    const isAway = ({ x, z }: Spot, least: number) => {
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / square));
      return Math.hypot(ax + dx * t - x, az + dz * t - z) >= least;
    };
    return (
      isAway(camera, CHECKS.camera.path) &&
      isAway(officer, CHECKS.officer.path) &&
      (!crossing || isAway(gate, CHECKS.crossing))
    );
  });
}

/**
 * The speed check with its gate `s` metres along a lane, or undefined when a rule forbids it.
 * Without `grids` it looks at all lanes first, which takes some ms: chooseSites passes them.
 */
export function siteAt(
  world: SiteWorld,
  ref: number,
  s: number,
  grids: LaneGrids = allAtOnce(gridLanes(world.graph.lanes)),
): CheckSite | undefined {
  const { graph, contains, busStops, parked } = world;
  const lane = graph.lanes[ref] as Lane;
  const limit = limitOf(lane);
  if (!limit || s < CHECKS.lane.before || s > lane.length - CHECKS.lane.behind) return undefined;
  const gate = lanePose(lane, s);
  const car = beside(lane, s + CHECKS.car.ahead, CHECKS.car.right);
  if (!contains(gate.x, gate.z) || !contains(car.x, car.z)) return undefined;
  if (!isStraight(lane, s, gate.heading) || !groundIsFree(world, ref, s, [])) return undefined;
  if (busStops.some((stop) => apart(stop, gate) < CHECKS.busStop)) return undefined;
  if (parked.some((other) => apart(other, car) < CHECKS.parked)) return undefined;
  const camera = beside(lane, s, CHECKS.camera.right);
  const officer = beside(lane, s + CHECKS.officer.ahead, CHECKS.officer.right);
  if (!awayFromLanes(graph, grids, ref, gate, car)) return undefined;
  if (!awayFromPaths(graph, gate, camera, officer)) return undefined;
  const at = s + CHECKS.car.ahead;
  const { x, z } = lanePose(lane, at);
  return {
    ...gate,
    lane: ref,
    s,
    limit,
    camera: { x: camera.x, z: camera.z },
    facing: wrapAngle(gate.heading + Math.PI),
    officer: { x: officer.x, z: officer.z },
    car: { ref, at, x, z },
  };
}

/**
 * The places of one session. The first one is near the start of the player's car; the others are
 * anywhere. The first steps look at the lanes; then a step is one draw. A map with little room gives
 * fewer places.
 */
export function* chooseSites(
  world: SiteWorld,
  random: Rng,
  start: Spot,
): Steps<readonly CheckSite[]> {
  const { lanes } = world.graph;
  const { lane: ends, first } = CHECKS;
  const long = lanes.flatMap((lane, ref) => (limitOf(lane) ? [ref] : []));
  const isNear = (away: number) => away >= first.least && away <= first.most;
  const grids = yield* gridLanes(lanes);
  yield;
  const near: number[] = [];
  let asked = 0;
  for (const ref of long) {
    const lane = lanes[ref] as Lane;
    for (let s: number = ends.before; s <= lane.length - ends.behind; s += 10) {
      asked += 1;
      if (!isNear(apart(lanePose(lane, s), start))) continue;
      near.push(ref);
      break;
    }
    if (asked < PER_STEP) continue;
    asked = 0;
    yield;
  }
  yield;
  const sites: CheckSite[] = [];
  /** A random place on one of these lanes. */
  const draw = (refs: readonly number[]) => {
    const ref = refs[random.int(refs.length)] as number;
    const { length } = lanes[ref] as Lane;
    return siteAt(world, ref, random.range(ends.before, length - ends.behind), grids);
  };
  let draws = 0;
  for (; near.length > 0 && sites.length === 0 && draws < CHECKS.firstDraws; draws++) {
    const site = draw(near);
    if (site && isNear(apart(site, start))) sites.push(site);
    yield;
  }
  for (; long.length > 0 && sites.length < CHECKS.most && draws < CHECKS.draws; draws++) {
    const site = draw(long);
    const fits =
      site &&
      apart(site, start) >= first.least &&
      sites.every((other) => apart(other, site) >= CHECKS.between);
    if (fits) sites.push(site);
    yield;
  }
  return sites;
}
