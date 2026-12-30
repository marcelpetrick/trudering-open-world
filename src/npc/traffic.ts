// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic cars on the lane graph: car following with the intelligent driver model, give way
 * at junctions (higher road class first, else right before left), traffic lights, and
 * braking for people and the player. On top of it each car has a small state machine
 * (REQ-028): it passes a standing obstacle on the opposite lane. When its driver honks, and at whom,
 * is in horns.ts (REQ-078).
 */
import { ALL_SHAPES } from "../cars/carShapes";
import { boxGap, type Box } from "../cars/collision";
import { GEARS, type Gear } from "../cars/streetVehicles";
import {
  lanePose,
  nearestOnLane,
  trafficShares,
  type Lane,
  type Pose,
  type RoadGraph,
} from "./graph";
import { IDM, idmAcceleration } from "./idm";
import { longPose, placeFrom } from "./longWays";
import { SMALL, createTrafficGrid } from "./trafficGrid";

/** What a traffic car does (REQ-028). */
export type CarState = "drive" | "follow" | "wait" | "pass" | "honk";

/** A pass beside its lane: how far to the side it goes and where it turns back. */
export interface Pass {
  /** Metres to the left; negative on the right side. */
  readonly width: number;
  /** Distance along the own lane where the car turns back to its lane. */
  until: number;
  /** It goes round a standing thing (REQ-059), so it goes on over the next lanes of the route. */
  readonly onward?: true;
}

export interface TrafficCar {
  readonly id: number;
  lane: number;
  /** Distance of the car centre along its lane in m. */
  s: number;
  /** m/s */
  speed: number;
  /** The lanes the car will take after its current one. */
  route: number[];
  /** Index into ALL_SHAPES. */
  readonly variant: number;
  /**
   * REQ-103: only a long vehicle has it: the lanes behind its middle on which its rear still is, the last
   * one at the end.
   */
  trail?: number[];
  /** Paint colour as sRGB hex. */
  readonly paint: number;
  /** Seconds spent waiting at a stop line. */
  waited: number;
  /** Seconds left standing still after a crash. */
  stalled: number;
  /**
   * The junction node this car has claimed: set when it decides to drive in, at the latest
   * where it can still stop, and cleared once it has left the junction (REQ-026 (5), (6)).
   */
  reserved?: number | undefined;
  /** REQ-026: the junction it has claimed has lights: cars whose ways do not meet share it. */
  byLight?: boolean;
  /** The number of the car this one stands and waits for, and the seconds that it has stood so. */
  waitsFor?: number | undefined;
  stood: number;
  state: CarState;
  /** Distance to the left of the lane centre in m (passing). */
  shift: number;
  /** Sideways speed in m/s, positive to the left. */
  drift: number;
  pass?: Pass | undefined;
  /** Seconds standing behind a standing obstacle (a wreck or the player's parked car). */
  blocked: number;
  /** REQ-026: seconds that the car has stood with the player on foot right before it. */
  barred?: number;
  /** Seconds left in the honk state (REQ-078). */
  honking: number;
  /** 1 while the driver flashes the headlights with a long honk, else 0 (REQ-078). */
  flash?: number;
  /** REQ-091: seconds that the car has stood for people in its way. */
  yielded?: number;
  /** REQ-091: it has stood long enough: who has not started to cross lets it go first. */
  asks?: boolean;
}

/** Something to brake for: a person or the player, as a circle. */
export interface Obstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** True for the player (the player's car or the walker): cars honk at them. */
  readonly player?: boolean;
  /** Speed in m/s (signed); an obstacle slower than 0.5 m/s stands. */
  readonly speed?: number;
  /** A car-shaped obstacle: its box sets the width it takes on a lane. */
  readonly box?: {
    readonly heading: number;
    readonly halfLength: number;
    readonly halfWidth: number;
  };
  /** The car this obstacle stands for, which does not brake for itself. */
  readonly owner?: number;
  /** Stops the car's forward travel at contact, even if it appeared too close to brake. */
  readonly stopAtContact?: boolean;
  /** REQ-039: a thrown car off its lane; once it stands, cars pass it as any wreck. */
  readonly wreck?: boolean;
  /** REQ-091: only people have it: where they walk or look, 0 faces +z. */
  readonly heading?: number;
  /** How fast a person walks now in m/s; a usual pace without it. */
  readonly pace?: number;
  /** True while a person is on a crossing, not at the kerb: a car can tell when they are out of its way. */
  readonly crosses?: boolean;
}

export type LightState = "red" | "amber" | "green" | "off";

/**
 * The traffic light state for cars arriving at a junction node (by OSM node ID) with the
 * given heading. The street-life module provides the real one.
 */
export type TrafficLightState = (nodeId: number, heading: number) => LightState;

/** No traffic lights anywhere: the fallback without street life. */
export const lightsOff: TrafficLightState = () => "off";

export interface TrafficInput {
  readonly obstacles: readonly Obstacle[];
  readonly trafficLightState: TrafficLightState;
  /** An integer in [0, count), from the seeded random numbers. */
  pick: (count: number) => number;
  /** REQ-103: the lanes that each long type takes (longWays.ts); all of them without it. */
  readonly longWays?: ReadonlyMap<number, ReadonlySet<number>> | undefined;
  /** Returns something when a house, a tree or a parked car is in the way of a move (REQ-059). */
  wall?: (from: Pose, to: Pose) => object | undefined;
  /**
   * REQ-091: for how many steps the car decides now. 0: it only rolls on in this step, because it has
   * decided for this one before. Without it every car decides in every step.
   */
  beat?: (car: TrafficCar, pose: Pose) => number;
}

/** How far ahead a car looks for cars, stop lines and obstacles, in m. */
const LOOKAHEAD = 70;
// REQ-091 (first guesses, to be tuned).
/** A car passes somebody who walks beside it with this much room (m) ... */
const SIDE_ROOM = 0.1;
/** ... who comes nearer by less than this (m/s) ... */
const SIDE_DRIFT = 0.3;
/** ... at this speed (m/s), about 11 km/h. */
const BESIDE_SPEED = 3;
/** It tests in steps of this length (m) whether its body turns over them. */
const SWEEP_STEP = 0.25;
/** The pace (m/s) of somebody whose pace is not known. */
const USUAL_PACE = 1.4;
/** A car watches the people on a crossing this far (m) to each side of the lane centre. */
const CROSSING_REACH = 4;
/** They must come into its way this long (s) after its front has passed them ... */
const GAP_AFTER = 0.5;
/** ... or be out of it this long (s) before it gets there. */
const GAP_BEFORE = 1;
/** A car that has stood this long (s) for people asks for its turn ... */
const ASK_SECONDS = 3;
/** ... and has it when it drives faster than this (m/s): then people wait for it anyway. */
const MOVES = 1;
/** A car checks the junction ahead from this distance. */
const STOP_CHECK = 45;
/** Cars this close to a junction on a lane with right of way are taken into account. */
const YIELD_REACH = 30;
/** A car waiting this close to its stop line counts even when it stands still. */
const WAITING_REACH = 8;
/** People and the player closer than this to the lane centre are in the way. */
const LANE_HALF_WIDTH = 1.3;
/** After this many seconds at a stop line a car gives up waiting for its turn (deadlock). */
const PATIENCE = 4;
/** At green, cars pass each other when the middles of their ways stay their widths and this (m) apart. */
const PASSING_ROOM = 0.6;
/** The middles of two ways are compared in steps of this length (m). */
const WAY_STEP = 0.5;
/** A way that bends by more than this (rad) to the left is a left turn. */
const LEFT_TURN = Math.PI / 6;
/** Traffic comes towards a car when their ways differ from opposite ones by less than 45 degrees. */
const OPPOSITE = -Math.SQRT1_2;
/** Braking used to decide whether a car can still stop for a light, in m/s². */
const STOP_BRAKING = 4;
/** Bumper gap (m) that a car keeps to the car or the stop line ahead when it stands. */
const STAND_GAP = 2;
/** Spare road (m) that a car wants behind it, so that it stands clear of the last junction. */
const STAND_SPARE = 0.5;
/** Who has waited longer than this (s) gets the next place on the link behind the junction. */
const LONG_WAIT = 45;
/** Cars that wait for each other in a circle this long (s) need one that goes first (> PATIENCE). */
const CIRCLE_SECONDS = 7;
/** A car that goes first out of a circle of waiting cars keeps this far (m) from the others ... */
const SQUEEZE_GAP = 0.2;
/** ... at every place this far (m) apart on its way. */
const SQUEEZE_STEP = 0.5;
/** A car claims the junction when it could no longer stop this many steps later. */
const CLAIM_STEPS = 2;
/** Braking used to slow down for slower lanes ahead, in m/s². */
const ANTICIPATION = 1.5;

// REQ-028 (A-25: first guesses, to be tuned).
/** A car blocked this long (s) by a standing obstacle passes it when it can. */
export const BLOCKED_PASS_SECONDS = 3;
/** The opposite lane must be free this far (m) ahead of the front bumper to pass. */
export const PASS_FREE_AHEAD = 40;
/** Below this speed (m/s) a car or obstacle stands. */
const STANDING = 0.5;
/** An obstacle within this bumper gap (m) of a standing car blocks it. */
const BLOCK_REACH = 8;
/** REQ-078: who stands this far (m) or less before a red light waits for it. */
export const LIGHT_REACH = 12;
/** Sideways speed (m/s) when moving over to the opposite lane and back. */
const SHIFT_SPEED = 1.5;
/** Gap (m) kept to the passed obstacle before turning back. */
const PASS_GAP = 3;
/** Room (m) the turn back needs before the end of the lane. */
const RETURN_ROOM = 10;
/** A car goes round a thing with this much more room (m) than it needs. */
const DODGE_MARGIN = 0.05;
/** So far (m) it leaves its lane and the opposite one: there is no road farther out. */
const DODGE_ROOM = 0.5;
/** A road with a lane each way has at least this much room (m) to the left of a lane. */
const DODGE_LEFT = 1.4;
/** It needs this many metres to come back for each metre beside its lane. */
const DODGE_RETURN = 4;
/** On the street of a car a vehicle drives away from it when it heads less than 15 degrees aside. */
const DRIVES_AWAY = Math.cos(Math.PI / 12);
/** A car that waits at a stop line stands at most this far (m) before it. */
const STOP_GAP = 3;
/** It tests the way beside a thing for walls in steps of this length (m). */
const DODGE_STEP = 2;
/** The opposite lane centre is this far (m) to the left, at most. */
const OPPOSITE_REACH = 8;
/** Cars whose centres are this far (m) apart sideways do not follow each other. */
const SIDE_CLEAR = 2;
/** Oncoming cars stop this far (m) beyond the point where a passing car turns back. */
const RESERVE_AHEAD = 12;
/** Cars do not turn into a dead end shorter than this (m): two of them would block each other. */
const STUB_LENGTH = 15;
/** The most a car turns (rad) while it moves sideways. */
const MAX_TURN = 0.35;
/** REQ-103: ... and a long vehicle, whose ends swing far out. */
const LONG_TURN = 0.12;
/** So much more room (m) its ends need beside another car where their ways meet. */
const SWING = 1;
/** Half the length (m) of the longest usual car; what is longer has a trail. */
export const USUAL_HALF = 2.45;
/** Its rear is out of a junction this far (m) behind it. */
const REAR_ROOM = 0.5;
/** A leading car within this bumper gap (m) is followed. */
const FOLLOW_REACH = 40;

export function halfLength(car: TrafficCar): number {
  return (ALL_SHAPES[car.variant]?.length ?? 0) / 2;
}

function halfWidth(car: TrafficCar): number {
  return (ALL_SHAPES[car.variant]?.width ?? 0) / 2;
}

/** The car at its place, as other cars go round it. */
function bodyOf(car: TrafficCar, { x, z, heading }: Pose) {
  const box = { heading, halfLength: halfLength(car), halfWidth: halfWidth(car) };
  return { x, z, radius: box.halfLength, box, owner: car.id };
}

function laneAt(graph: RoadGraph, index: number): Lane {
  return graph.lanes[index] as Lane;
}

/** Per graph, the turn links that lead into a dead end too short to turn round in. */
const stubLinks = new WeakMap<RoadGraph, ReadonlySet<number>>();

function stubsOf(graph: RoadGraph): ReadonlySet<number> {
  let stubs = stubLinks.get(graph);
  if (!stubs) {
    /**
     * True when every way on from the lane leads back to the node `from` within `room` metres. A
     * node may cut the dead end in two.
     */
    const isStub = (at: number, from: number, room: number): boolean => {
      const { length, next, node } = laneAt(graph, at);
      const ways = next.flatMap((turn) => laneAt(graph, turn).next);
      return (
        length < room &&
        next.length > 0 &&
        ways.every((on) => laneAt(graph, on).node === from || isStub(on, node, room - length))
      );
    };
    const intoStub = ({ junction, node, next }: Lane) =>
      junction && next.length > 0 && next.every((at) => isStub(at, node, STUB_LENGTH));
    stubs = new Set(graph.lanes.flatMap((lane, index) => (intoStub(lane) ? [index] : [])));
    stubLinks.set(graph, stubs);
  }
  return stubs;
}

/**
 * Adds lanes to the route until it reaches past the lookahead or a dead end. A busy street is chosen
 * more often (REQ-026), and a stub only where there is no other way. A long vehicle leaves the lanes
 * `longWays` only where none of them goes on, as after a crash (REQ-103).
 */
export function extendRoute(
  graph: RoadGraph,
  car: TrafficCar,
  pick: (count: number) => number,
  longWays?: ReadonlySet<number>,
) {
  let last = laneAt(graph, car.route.at(-1) ?? car.lane);
  let ahead = laneAt(graph, car.lane).length - car.s;
  for (const index of car.route) ahead += laneAt(graph, index).length;
  const stubs = stubsOf(graph);
  const shares = trafficShares(graph);
  const shareOf = (index: number) => shares[index] as number;
  while (ahead < LOOKAHEAD + 20 && last.next.length > 0) {
    const long = car.trail && longWays ? last.next.filter((turn) => longWays.has(turn)) : [];
    const open = long.length > 0 ? long : last.next.filter((turn) => !stubs.has(turn));
    const ways = open.length > 0 ? open : last.next;
    let left = pick(ways.reduce((sum, way) => sum + shareOf(way), 0));
    const index = ways.find((way) => (left -= shareOf(way)) < 0) ?? 0;
    car.route.push(index);
    last = laneAt(graph, index);
    ahead += last.length;
  }
}

export function createCar(
  graph: RoadGraph,
  start: Pick<TrafficCar, "id" | "lane" | "s" | "speed" | "variant" | "paint">,
  pick: (count: number) => number,
  longWays?: ReadonlySet<number>,
): TrafficCar {
  const car: TrafficCar = {
    ...start,
    route: [],
    waited: 0,
    stalled: 0,
    stood: 0,
    state: "drive",
    shift: 0,
    drift: 0,
    blocked: 0,
    honking: 0,
  };
  if (halfLength(car) > USUAL_HALF) car.trail = [];
  extendRoute(graph, car, pick, longWays);
  return car;
}

/** REQ-103: the place of a long vehicle: both axles are on the lanes. */
function poseOfLong(graph: RoadGraph, car: TrafficCar, trail: readonly number[]): Pose {
  const behind = trail.map((at) => laneAt(graph, at));
  const lanes = [...behind, ...[car.lane, ...car.route].map((at) => laneAt(graph, at))];
  const start = behind.reduce((sum, { length }) => sum + length, 0);
  // After a crash it can join the traffic where no lane is behind it yet.
  return longPose(lanes, start + car.s, GEARS[car.variant] as Gear, placeFrom);
}

/** The car's place: on its lane, moved `shift` metres to the left while it passes. */
export function carPose(graph: RoadGraph, car: TrafficCar): Pose {
  const { trail } = car;
  const pose = trail ? poseOfLong(graph, car, trail) : lanePose(laneAt(graph, car.lane), car.s);
  if (car.shift === 0 && car.drift === 0) return pose;
  const most = trail ? LONG_TURN : MAX_TURN;
  // The left-hand normal of the heading (sin h, cos h) is (cos h, -sin h).
  const turn = Math.min(most, Math.max(-most, Math.atan2(car.drift, Math.max(car.speed, 1))));
  return {
    x: pose.x + Math.cos(pose.heading) * car.shift,
    z: pose.z - Math.sin(pose.heading) * car.shift,
    heading: pose.heading + turn,
  };
}

/** The rectangle that the car takes at a pose. */
export function boxAt(car: TrafficCar, { x, z, heading }: Pose): Box {
  return { x, z, heading, halfLength: halfLength(car), halfWidth: halfWidth(car) };
}

/** The rectangle around a lane in the ground plane. */
interface Bounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

const laneBounds = new WeakMap<Lane, Bounds>();

/** The rectangle around a lane, worked out once per lane. */
function boundsOf(lane: Lane): Bounds {
  let bounds = laneBounds.get(lane);
  if (!bounds) {
    bounds = {
      minX: Math.min(...lane.xs),
      maxX: Math.max(...lane.xs),
      minZ: Math.min(...lane.zs),
      maxZ: Math.max(...lane.zs),
    };
    laneBounds.set(lane, bounds);
  }
  return bounds;
}

/** True when the obstacle is too far from the lane to be in the way of a car on it. */
function clearOf({ minX, maxX, minZ, maxZ }: Bounds, obstacle: Obstacle, shift: number) {
  const { x, z, radius, box } = obstacle;
  const reach = box ? Math.max(radius, Math.hypot(box.halfLength, box.halfWidth)) : radius;
  const margin = LANE_HALF_WIDTH + Math.abs(shift) + reach;
  return x < minX - margin || x > maxX + margin || z < minZ - margin || z > maxZ + margin;
}

interface Stretch {
  readonly index: number;
  readonly lane: Lane;
  readonly bounds: Bounds;
  /** Distance from the car centre to the start of the lane (negative for its own lane). */
  readonly start: number;
}

function stretches(graph: RoadGraph, car: TrafficCar): Stretch[] {
  const own = laneAt(graph, car.lane);
  const path: Stretch[] = [{ index: car.lane, lane: own, bounds: boundsOf(own), start: -car.s }];
  let start = own.length - car.s;
  for (const index of car.route) {
    if (start > LOOKAHEAD) break;
    const lane = laneAt(graph, index);
    path.push({ index, lane, bounds: boundsOf(lane), start });
    start += lane.length;
  }
  return path;
}

/**
 * REQ-103: the distance (m) to the rear of a long vehicle that has turned off, but whose rear is still on
 * the way of the car; undefined when it is on none of these lanes.
 */
function rearOnWay(graph: RoadGraph, other: TrafficCar, path: readonly Stretch[]) {
  // Nearly every car is short and has none: this runs for each pair of cars in each step.
  if (!other.trail) return undefined;
  let back = halfLength(other) - other.s;
  let rear: number | undefined;
  for (const at of other.trail.toReversed()) {
    const { length } = laneAt(graph, at);
    const stretch = path.find(({ index }) => index === at);
    if (stretch) rear = stretch.start + Math.max(0, length - back);
    back -= length;
  }
  return rear;
}

/** The bumper gap, speed and car of the nearest car ahead on the route. */
function leader(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  path: readonly Stretch[],
) {
  let gap = Infinity;
  let speed = 0;
  let found: TrafficCar | undefined;
  for (const other of cars) {
    if (other === car || Math.abs(other.shift - car.shift) >= SIDE_CLEAR) continue;
    for (const { index, start } of path) {
      if (other.lane !== index) continue;
      if (index === car.lane && other.s <= car.s) break;
      const distance = start + other.s - halfLength(car) - halfLength(other);
      if (distance < gap) {
        gap = distance;
        speed = other.speed;
        found = other;
      }
      break;
    }
    const rear = rearOnWay(graph, other, path);
    if (rear === undefined || rear <= 0 || rear - halfLength(car) >= gap) continue;
    gap = rear - halfLength(car);
    speed = other.speed;
    found = other;
  }
  return { gap, speed, car: found };
}

function canStop(car: TrafficCar, distance: number) {
  return car.speed ** 2 / (2 * STOP_BRAKING) <= distance + 0.5;
}

/** How long (s) a car waits for the right of way of others; a little different for each car. */
function patienceOf(car: TrafficCar) {
  return PATIENCE + (car.id % 4) * 0.7;
}

/** The road (m) that a car needs on a link to stand there clear of the junction behind it. */
function standLength(car: TrafficCar) {
  return 2 * halfLength(car) + STAND_GAP + STAND_SPARE;
}

/**
 * True when the car has claimed the junction `node`: the one it drives into, and each one
 * after it that a link too short to stand on leads to. It crosses these in one go.
 */
function holds(graph: RoadGraph, car: TrafficCar, node: number) {
  if (car.reserved === undefined || car.reserved === node) return car.reserved === node;
  for (const index of [car.lane, ...car.route]) {
    const lane = laneAt(graph, index);
    if (lane.junction || lane.node === car.reserved) continue;
    if (lane.length >= standLength(car)) return false;
    if (lane.node === node) return true;
  }
  return false;
}

/** The lanes that the car takes in one go after the approach `index`, up to a link to stand on. */
function wayThrough(graph: RoadGraph, car: TrafficCar, index: number) {
  const lanes = [car.lane, ...car.route];
  const way = lanes.slice(lanes.indexOf(index) + 1);
  const end = way.findIndex((at) => {
    const { junction, length } = laneAt(graph, at);
    return !junction && length >= standLength(car);
  });
  return end < 0 ? way : way.slice(0, end + 1);
}

/**
 * True when the other car drives ahead of this one on the same way, past the junction after the
 * approach `index`. It has its way out, so this car may follow it. At the end of a street the way
 * may turn round and cross that junction again: then the other car must be past it again too.
 */
function drivesAhead(graph: RoadGraph, car: TrafficCar, other: TrafficCar, index: number) {
  if (other.speed < STANDING) return false;
  const { node } = laneAt(graph, index);
  const way = wayThrough(graph, car, index);
  const last = way.findLastIndex(
    (at) => laneAt(graph, at).junction && laneAt(graph, at).node === node,
  );
  return way.indexOf(other.lane) > Math.max(0, last);
}

/** Per graph, the least distance (m) between the middles of two links, by the numbers of both. */
const linkGaps = new WeakMap<RoadGraph, Map<number, number>>();

function linkGap(graph: RoadGraph, one: number, two: number): number {
  let gaps = linkGaps.get(graph);
  if (!gaps) linkGaps.set(graph, (gaps = new Map<number, number>()));
  const [a, b] = one < two ? [one, two] : [two, one];
  const key = a * graph.lanes.length + b;
  let gap = gaps.get(key);
  if (gap === undefined) {
    gap = Infinity;
    const [first, second] = [laneAt(graph, a), laneAt(graph, b)];
    for (let s = 0; s < first.length + WAY_STEP; s += WAY_STEP) {
      const { x, z } = lanePose(first, s);
      const near = lanePose(second, nearestOnLane(second, x, z).s);
      gap = Math.min(gap, Math.hypot(x - near.x, z - near.z));
    }
    gaps.set(key, gap);
  }
  return gap;
}

/** The link that the car takes, or is on, over the junction `node`. */
function linkOver(graph: RoadGraph, car: TrafficCar, node: number) {
  return [car.lane, ...car.route].find((at) => {
    const lane = laneAt(graph, at);
    return lane.junction && lane.node === node;
  });
}

/**
 * True when the ways of the two cars over the junction `node` come too close for both at once. One that
 * is over it already, but not clear of it, counts too.
 */
function waysMeet(graph: RoadGraph, car: TrafficCar, other: TrafficCar, node: number) {
  const own = linkOver(graph, car, node);
  const theirs = linkOver(graph, other, node);
  // The way of a car can end before the junction: nobody knows then how far apart they are.
  if (own === undefined || theirs === undefined) return true;
  const swing = car.trail || other.trail ? SWING : 0;
  return linkGap(graph, own, theirs) < halfWidth(car) + halfWidth(other) + PASSING_ROOM + swing;
}

/** True when the car turns left over the junction after the approach `index`. */
function turnsLeft(graph: RoadGraph, car: TrafficCar, index: number) {
  const last = wayThrough(graph, car, index).at(-1) as number;
  const lane = laneAt(graph, index);
  const turn = lanePose(laneAt(graph, last), 0).heading - lanePose(lane, lane.length).heading;
  return Math.atan2(Math.sin(turn), Math.cos(turn)) > LEFT_TURN;
}

/**
 * REQ-026: at green, the car that comes towards one that turns left and crosses its way. One that
 * stands for another car lets it pass, so the two never wait for each other.
 */
function oncoming(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  lights: TrafficLightState,
) {
  if (!turnsLeft(graph, car, index)) return undefined;
  const lane = laneAt(graph, index);
  const own = lanePose(lane, lane.length).heading;
  // The street after the turn ends at the next junction, which the car does not cross yet.
  const links = wayThrough(graph, car, index).map((at) => laneAt(graph, at));
  const nodes = links.filter(({ junction }) => junction).map(({ node }) => node);
  return cars.find((other) => {
    const at = laneAt(graph, other.lane);
    if (at.junction || !nodes.includes(at.node) || at.length - other.s > YIELD_REACH) return false;
    const { heading } = lanePose(at, at.length);
    if (Math.cos(heading - own) > OPPOSITE) return false;
    if (other.speed < STANDING && other.waitsFor !== undefined) return false;
    return (
      lights(graph.nodeIds[at.node] as number, heading) === "green" &&
      !turnsLeft(graph, other, other.lane) &&
      waysMeet(graph, car, other, at.node)
    );
  });
}

/**
 * The car that would make this one stand in a junction after the approach `index`: the last
 * one on a full link behind it, or one that holds the junction after a link too short to stand on.
 */
function noWayOut(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  green: boolean,
): TrafficCar | undefined {
  for (const at of wayThrough(graph, car, index)) {
    const lane = laneAt(graph, at);
    if (lane.junction) continue;
    if (lane.length >= standLength(car)) return fullLink(graph, cars, car, at, index);
    const holder = cars.find((other) => {
      if (other === car) return false;
      const { junction, node } = laneAt(graph, other.lane);
      const inside = other.lane === at || (junction && node === lane.node);
      // Most cars are elsewhere, so this comes before the questions that cost more.
      if (!inside && !holds(graph, other, lane.node)) return false;
      if (drivesAhead(graph, car, other, index) || queuesBehind(graph, car, other, at))
        return false;
      if (green && other.lane !== at && !waysMeet(graph, car, other, lane.node)) return false;
      return car.waited <= patienceOf(car) || !getsPast(graph, cars, car, other);
    });
    if (holder) return holder;
  }
  return undefined;
}

/**
 * REQ-026: a car from another street that has waited long for a place on the link `at`: it gets the
 * next one, or a busy street would fill the link again and again. Two that have both waited long do
 * not wait for each other, and nobody keeps a place for one who cannot come: a thing or the player on
 * foot is in its way, or in that of a car before it. Who has claimed a junction drives on: a car that
 * stood in it would keep everybody there.
 */
function waitsLonger(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  at: number,
): TrafficCar | undefined {
  if (car.waited > LONG_WAIT || car.reserved !== undefined) return undefined;
  return cars.find(
    (other) =>
      other.waited > LONG_WAIT &&
      other.lane !== car.lane &&
      wayThrough(graph, other, other.lane).includes(at) &&
      !cars.some((one) => one.lane === other.lane && (isStuck(one) || isBarred(one, other))),
  );
}

/**
 * The last car on the link `at` when it leaves no room for this one, also counting cars ahead, or the
 * one that gets the only place there.
 */
function fullLink(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  at: number,
  index: number,
) {
  let last: TrafficCar | undefined;
  let packed = laneAt(graph, at).length;
  let rear = Infinity;
  for (const other of cars) {
    const onLink = other !== car && other.lane === at;
    if (!onLink && !(other.route.includes(at) && drivesAhead(graph, car, other, index))) continue;
    // Cars that still roll close up to the ones ahead; a standing one stays where it is.
    packed -= 2 * halfLength(other) + STAND_GAP;
    if (onLink && other.speed < STANDING) rear = Math.min(rear, other.s - halfLength(other));
    if (!last || !onLink || other.s < last.s) last = other;
  }
  const room = Math.min(packed, rear) - standLength(car);
  if (last && room < 0) return last;
  const longer = waitsLonger(graph, cars, car, at);
  return longer && room < 2 * halfLength(longer) + STAND_GAP ? longer : undefined;
}

/**
 * True when the other car comes to the junction after `index` behind this one, on the same way. It
 * cannot get past, so its claim of the junction must not hold this car: both would stand for good.
 */
function queuesBehind(graph: RoadGraph, car: TrafficCar, other: TrafficCar, index: number) {
  if (other.lane === car.lane) return other.s < car.s;
  const { node } = laneAt(graph, index);
  const lanes = [other.lane, ...other.route];
  const end = lanes.findIndex(
    (at) => !laneAt(graph, at).junction && laneAt(graph, at).node === node,
  );
  return lanes[end] === index && lanes.slice(0, end + 1).includes(car.lane);
}

/**
 * The car that keeps this one out of the junction after `index`, whatever the right of way is. With a
 * `green` light those whose ways do not meet drive at the same time (REQ-026).
 */
function heldBy(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  green: boolean,
): TrafficCar | undefined {
  const { node } = laneAt(graph, index);
  const patient = car.waited <= patienceOf(car);
  const holder = cars.find((other) => {
    if (other === car) return false;
    // A car crossing the junction from another approach keeps it busy.
    const at = laneAt(graph, other.lane);
    const crosses = at.junction && at.node === node && at.from !== index;
    // First come, first served: another car has claimed this junction. A crashed car that
    // holds its claim is passed once the waiting car has run out of patience.
    const claims =
      !crosses &&
      holds(graph, other, node) &&
      (other.stalled === 0 || patient) &&
      !queuesBehind(graph, car, other, index) &&
      !drivesAhead(graph, car, other, index);
    if (!crosses && !claims) return false;
    if (green && !waysMeet(graph, car, other, node)) return false;
    return patient || !getsPast(graph, cars, car, other);
  });
  return holder ?? noWayOut(graph, cars, car, index, green);
}

/** True when the car touches no other one on its way through the junction after `index`. */
function wayClear(graph: RoadGraph, cars: readonly TrafficCar[], car: TrafficCar, index: number) {
  const lanes = [car.lane, ...car.route];
  const way = lanes.slice(0, lanes.indexOf(index) + 3);
  // It follows the cars ahead on its own way as always.
  const others = cars.filter((other) => other !== car && !way.includes(other.lane));
  const boxes = others.map((other) => boxAt(other, carPose(graph, other)));
  let from = car.s;
  for (const [k, at] of way.entries()) {
    const lane = laneAt(graph, at);
    // On the link behind the junction, until the rear of the car is out of it.
    const to = k > 0 && !lane.junction ? Math.min(lane.length, halfLength(car)) : lane.length;
    for (let s = from; s <= to; s += SQUEEZE_STEP) {
      const here = boxAt(car, lanePose(lane, s));
      if (boxes.some((box) => boxGap(here, box) < SQUEEZE_GAP)) return false;
    }
    from = 0;
  }
  return true;
}

/**
 * True when the cars wait for each other in a circle that starts and ends at `car`, all of them
 * for longer than CIRCLE_SECONDS: one of them must go first, or they would stand there for good.
 */
function inCircle(cars: readonly TrafficCar[], car: TrafficCar) {
  const seen = new Set<TrafficCar>();
  let at: TrafficCar | undefined = car;
  while (at && at.stood > CIRCLE_SECONDS && !seen.has(at)) {
    seen.add(at);
    const next: number | undefined = at.waitsFor;
    if (next === car.id) return true;
    at = cars.find(({ id }) => id === next);
  }
  return false;
}

const isStuck = (car: TrafficCar) => car.blocked > BLOCKED_PASS_SECONDS && !car.pass;
/** True when the player on foot keeps this car, and so the other one on the same lane, from driving. */
const isBarred = (car: TrafficCar, other: TrafficCar) =>
  (car.barred ?? 0) > BLOCKED_PASS_SECONDS && car.s >= other.s;

/**
 * REQ-059: true when the other car stands behind a thing that it cannot go round, or queues behind
 * such a car, and this car gets past it on its way over the junction. Waiting for it could last
 * for ever.
 */
function getsPast(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  other: TrafficCar,
) {
  if (other.speed >= STANDING) return false;
  const held = cars.some(
    (one) => isStuck(one) && (one.lane === other.lane || one.lane === other.route[0]),
  );
  if (!held) return false;
  const body = bodyOf(other, carPose(graph, other));
  return !stretches(graph, car).some(({ lane, bounds, start }) => {
    if (clearOf(bounds, body, 0)) return false;
    const { s, offset } = nearestOnLane(lane, body.x, body.z);
    if (start + s <= 0) return false;
    return Math.abs(offset) <= roomBeside(car, body, lanePose(lane, s).heading);
  });
}

/**
 * The light for the car at the end of the approach `index`. Where it has none, the first one of the
 * junctions that the car crosses in the same go counts.
 */
function lightFor(graph: RoadGraph, car: TrafficCar, index: number, lights: TrafficLightState) {
  for (const at of [index, ...wayThrough(graph, car, index)]) {
    const lane = laneAt(graph, at);
    if (lane.junction || (at !== index && lane.length >= standLength(car))) continue;
    const light = lights(graph.nodeIds[lane.node] ?? -1, lanePose(lane, lane.length).heading);
    if (light !== "off") return light;
  }
  return "off";
}

/** Why a car must stop at the end of its approach lane: a light, or another car. */
interface Hold {
  readonly by?: TrafficCar;
}

/** What makes the car stop at the end of the approach lane `index`; undefined when it may go. */
function mustStop(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  distance: number,
  lights: TrafficLightState,
): Hold | undefined {
  const lane = laneAt(graph, index);
  if (!canStop(car, distance - halfLength(car))) return undefined;
  // It crosses the junctions that it holds in one go: the light before the first one counts.
  const inside = holds(graph, car, lane.node);
  const light = inside ? "off" : lightFor(graph, car, index, lights);
  if (light === "red" || light === "amber") return {};
  // Those who drive in together at green also share the inner nodes of the junction.
  const green = inside ? car.byLight === true : light === "green";
  const holder =
    heldBy(graph, cars, car, index, green) ??
    (green ? oncoming(graph, cars, car, index, lights) : undefined);
  if (holder) return { by: holder };
  if (inside || car.waited > patienceOf(car)) return undefined;
  const first = cars.find((other) => {
    if (!lane.yieldTo.includes(other.lane)) return false;
    // The front counts: that of a long vehicle is farther from its middle.
    const longer = Math.max(0, halfLength(other) - USUAL_HALF);
    const remaining = laneAt(graph, other.lane).length - other.s - longer;
    return remaining < YIELD_REACH && (other.speed > 0.5 || remaining < WAITING_REACH);
  });
  return first && { by: first };
}

/** The stop line ahead, and the car that keeps this one there; Infinity when it may go on. */
function stopLine(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  path: readonly Stretch[],
  lights: TrafficLightState,
  dt: number,
): Hold & { readonly end: number } {
  const free = { end: Infinity };
  let first = true;
  for (const { index, lane, start } of path) {
    if (lane.junction) continue;
    const end = start + lane.length;
    if (end > STOP_CHECK || lane.next.length === 0) return free;
    if (car.reserved !== lane.node) {
      const hold = mustStop(graph, cars, car, index, end, lights);
      // The first car of a waiting circle whose way is clear goes, whatever others have claimed.
      const goes = first && hold?.by && inCircle(cars, car) && wayClear(graph, cars, car, index);
      if (hold && !goes) return { ...hold, end };
      // Claim the junction at the last step where the car can still stop. Until then it keeps
      // checking the give-way rules; a car that comes later sees the claim while it can stop.
      const late = !canStop(car, end - halfLength(car) - car.speed * dt * CLAIM_STEPS);
      if (goes || (first && late)) {
        // The inner nodes of a junction have no light of their own: the mark stays until it is out.
        car.byLight ||= lightFor(graph, car, index, lights) !== "off";
        car.reserved = lane.node;
      }
    }
    // Behind a junction that it holds the car already brakes for the next one.
    if (!holds(graph, car, lane.node)) return free;
    first = false;
  }
  return free;
}

/** Half the width (m) an obstacle takes across a lane with the given heading. */
function sideReach(obstacle: Obstacle, heading: number) {
  const box = obstacle.box;
  if (!box) return obstacle.radius;
  const turn = box.heading - heading;
  return box.halfLength * Math.abs(Math.sin(turn)) + box.halfWidth * Math.abs(Math.cos(turn));
}

/** From middle to middle, this much room (m) a car needs beside a standing one. */
function roomBeside(car: TrafficCar, body: Obstacle, heading: number) {
  return halfWidth(car) + sideReach(body, heading) + DODGE_MARGIN;
}

/** True when the obstacle is in the way of a car `shift` metres left of the lane centre. */
function inTheWay(
  lane: Lane,
  hit: { s: number; offset: number },
  obstacle: Obstacle,
  shift: number,
) {
  const side = Math.abs(hit.offset + shift) - LANE_HALF_WIDTH;
  // Most obstacles are circles: only a box needs the lane heading.
  if (side > obstacle.radius && !obstacle.box) return false;
  if (side <= 0) return true;
  return side <= sideReach(obstacle, lanePose(lane, hit.s).heading);
}

/** REQ-091: the people of this step. Each step fills it again. */
const grid = createTrafficGrid(CROSSING_REACH);

/** What the car found on its way so far. */
interface Found {
  gap: number;
  contactGap: number;
  obstacle?: Obstacle;
  /** Of two at the same distance the first one in the list counts. */
  index: number;
  /** REQ-091: the bumper gap to the nearest person whom the car passes slowly. */
  beside: number;
}

const isPerson = ({ heading, box, player }: Obstacle) =>
  heading !== undefined && !box && player !== true;

/** The time (s) that a car needs for the next `distance` metres when nothing holds it. */
function timeFor(speed: number, distance: number) {
  const a = IDM.maxAcceleration;
  return (Math.sqrt(speed * speed + 2 * a * distance) - speed) / a;
}

/** True when the body of the car, as it turns on its way, comes over somebody beside it. */
function sweepsOver(
  car: TrafficCar,
  path: readonly Stretch[],
  { x, z, radius }: Obstacle,
  distance: number,
) {
  const [long, wide] = [halfLength(car), halfWidth(car)];
  const reach = long + radius;
  for (let at = Math.max(0, distance - reach); at <= distance + reach; at += SWEEP_STEP) {
    const place = placeAhead(path, at, car.shift);
    const [sin, cos] = [Math.sin(place.heading), Math.cos(place.heading)];
    const [dx, dz] = [x - place.x, z - place.z];
    const along = Math.max(0, Math.abs(dx * sin + dz * cos) - long);
    const aside = Math.max(0, Math.abs(dx * cos - dz * sin) - wide);
    if (Math.hypot(along, aside) < radius) return true;
  }
  return false;
}

/** How fast (m/s) a car drives `gap` m before somebody whom it passes slowly. */
const speedBefore = (gap: number) =>
  Math.sqrt(BESIDE_SPEED ** 2 + 2 * ANTICIPATION * Math.max(0, gap));

/**
 * REQ-091: what a person ahead means for the car. Beside its way they only slow it down. On a
 * crossing they stop it unless the gap is long enough: they come only after it, or are gone before.
 */
function meetPerson(
  car: TrafficCar,
  path: readonly Stretch[],
  { lane, start }: Stretch,
  person: Obstacle,
  hit: { s: number; offset: number },
): "stops" | "slows" | "free" {
  const { x, z, radius, heading = 0, pace = USUAL_PACE, crosses } = person;
  const side = hit.offset + car.shift;
  const aside = Math.abs(side);
  const inBand = aside <= LANE_HALF_WIDTH + radius;
  // Most people are on a sidewalk and stay there.
  if (!inBand && !crosses) return "free";
  const place = lanePose(lane, hit.s);
  /** How fast (m/s) they walk to the right of the lane, and towards its centre. */
  const across = pace * Math.sin(place.heading - heading);
  const nearing = side > 0 ? -across : across;
  const ahead = start + hit.s - halfLength(car);
  const touch = halfWidth(car) + radius;
  const body = touch + SIDE_ROOM;
  // The front has passed somebody beside the car, so it cannot run into them any more.
  const passed = ahead < 0 && aside >= touch;
  if (passed || (aside >= body && nearing <= SIDE_DRIFT)) {
    if (!inBand) return "free";
    return sweepsOver(car, path, person, start + hit.s) ? "stops" : "slows";
  }
  // Who stands here is in the way: no car is wider than the band.
  if (!crosses || pace === 0) return "stops";
  // Beyond the end of this stretch the next one tells how far aside they are.
  const beyond = (x - place.x) * Math.sin(place.heading) + (z - place.z) * Math.cos(place.heading);
  if (Math.abs(beyond) > LANE_HALF_WIDTH + radius) return "free";
  const gap = Math.max(0, ahead - radius);
  const comes = Math.max(0, aside - body) / Math.abs(across);
  const leaves = (body + Math.sign(nearing) * aside) / Math.abs(across);
  const isPast = timeFor(car.speed, gap + 2 * radius);
  return comes > isPast + GAP_AFTER || leaves < timeFor(car.speed, gap) - GAP_BEFORE
    ? "free"
    : "stops";
}

/** Notes the obstacle when it is in the way on this stretch. Returns true when it needs no other one. */
function meet(
  car: TrafficCar,
  path: readonly Stretch[],
  stretch: Stretch,
  obstacle: Obstacle,
  index: number,
  found: Found,
): boolean {
  const { lane, bounds, start } = stretch;
  // Most people are on a sidewalk away from the route: a cheap test spares the exact one.
  const person = isPerson(obstacle);
  const spare = obstacle.crosses ? CROSSING_REACH - LANE_HALF_WIDTH : 0;
  if (clearOf(bounds, obstacle, Math.abs(car.shift) + spare)) return false;
  const hit = nearestOnLane(lane, obstacle.x, obstacle.z);
  if (!person && !inTheWay(lane, hit, obstacle, car.shift)) return false;
  const distance = start + hit.s;
  // Somebody who walks beside its rear: they walk on soon, so the car can wait for them.
  const behind = distance <= 0;
  if (behind && !(person && obstacle.pace !== 0 && sweepsOver(car, path, obstacle, distance)))
    return false;
  const carFront = distance - halfLength(car);
  let free = carFront - obstacle.radius;
  if (person && !behind) {
    const effect = meetPerson(car, path, stretch, obstacle, hit);
    if (effect === "slows") found.beside = Math.min(found.beside, free);
    if (effect !== "stops") return false;
  }
  if (obstacle.stopAtContact) {
    const lanePoint = lanePose(lane, hit.s);
    const { heading } = lanePoint;
    const along =
      (obstacle.x - lanePoint.x) * Math.sin(heading) +
      (obstacle.z - lanePoint.z) * Math.cos(heading);
    const reach = sideReach(obstacle, heading + Math.PI / 2);
    // A projection clamped to a lane endpoint may be far from the cloth.
    if (Math.abs(along) > reach) return false;
    free = carFront + along - reach;
    // A car already over the cloth when it unfolds can clear it.
    if (free < -1e-8) return true;
    found.contactGap = Math.min(found.contactGap, Math.max(0, free));
  }
  if (free < found.gap || (free === found.gap && index < found.index)) {
    found.gap = free;
    found.obstacle = obstacle;
    found.index = index;
  }
  return true;
}

/**
 * Bumper gap to the nearest obstacle, and to the first obstacle that limits forward travel. Something
 * else stops the car after `enough` m, so an obstacle farther away does not matter and may be left out.
 */
function obstacleGap(
  car: TrafficCar,
  pose: Pose,
  path: readonly Stretch[],
  obstacles: readonly Obstacle[],
  enough: number,
): Found {
  const found: Found = { gap: Infinity, contactGap: Infinity, index: Infinity, beside: Infinity };
  const half = halfLength(car);
  /** Something of this radius on a stretch that starts `start` m ahead can still be the nearest. */
  const matters = (start: number, radius: number) =>
    start - half - radius <= Math.min(found.gap, enough);
  const counts = ({ x, z, owner }: Obstacle) =>
    owner !== car.id && (x - pose.x) ** 2 + (z - pose.z) ** 2 <= LOOKAHEAD * LOOKAHEAD;
  // The grid knows the lanes, but not the way of a car beside its lane.
  const inLane = car.shift === 0;
  for (const index of inLane ? grid.wide : obstacles.keys()) {
    const obstacle = obstacles[index] as Obstacle;
    if (!counts(obstacle)) continue;
    for (const stretch of path) {
      if (!obstacle.stopAtContact && !matters(stretch.start, obstacle.radius)) break;
      if (meet(car, path, stretch, obstacle, index, found)) break;
    }
  }
  if (!inLane) return found;
  // The stretches come in their order, so somebody on a later one is never nearer than on this one.
  for (const stretch of path) {
    if (!matters(stretch.start, SMALL)) break;
    // REQ-073: nobody farther behind the car than its own length can touch it, and nobody matters
    // who is beyond the place where it stops anyway.
    const [from, to] = [-half - SMALL, Math.min(found.gap, enough) + half + SMALL];
    const { lane, start } = stretch;
    for (const index of grid.near(lane, pose, LOOKAHEAD, from - start, to - start)) {
      const obstacle = obstacles[index] as Obstacle;
      if (counts(obstacle)) meet(car, path, stretch, obstacle, index, found);
    }
  }
  return found;
}

/** The distance to the opposite lane centre of each lane (undefined: none), per graph. */
type Widths = WeakMap<RoadGraph, Map<number, number | undefined>>;
const opposites: Widths = new WeakMap();
/** The same as the horns ask for it (REQ-078). They must not change where a car may pass. */
const seenWidths: Widths = new WeakMap();

/**
 * The distance to the centre of the opposite lane, to the left of the car, or undefined on
 * a one-way road. Found once per lane at the place where a car first asks.
 */
export function oppositeWidth(graph: RoadGraph, laneIndex: number, s: number, widths = opposites) {
  let known = widths.get(graph);
  if (!known) {
    known = new Map();
    widths.set(graph, known);
  }
  if (known.has(laneIndex)) return known.get(laneIndex);
  const pose = lanePose(laneAt(graph, laneIndex), s);
  let width: number | undefined;
  graph.lanes.forEach((other, index) => {
    if (index === laneIndex || other.junction) return;
    const hit = nearestOnLane(other, pose.x, pose.z);
    // Seen from the opposite lane, this car is on its left (a negative offset).
    const distance = -hit.offset;
    if (distance <= 0 || distance > OPPOSITE_REACH || distance >= (width ?? Infinity)) return;
    if (Math.cos(lanePose(other, hit.s).heading - pose.heading) > -0.9) return;
    width = distance;
  });
  known.set(laneIndex, width);
  return width;
}

/** True when no car or obstacle is on the opposite lane within PASS_FREE_AHEAD m. */
function oppositeFree(
  car: TrafficCar,
  pose: Pose,
  width: number,
  cars: readonly { readonly car: TrafficCar; readonly pose: Pose }[],
  obstacles: readonly Obstacle[],
) {
  const fx = Math.sin(pose.heading);
  const fz = Math.cos(pose.heading);
  /** True for something of half length `length` beside or ahead of the car on that lane. */
  const busy = (x: number, z: number, length: number, side: number) => {
    const along = (x - pose.x) * fx + (z - pose.z) * fz;
    // The left of the heading is (fz, -fx).
    const left = (x - pose.x) * fz - (z - pose.z) * fx;
    const behind = along + length < -halfLength(car);
    const far = along - length - halfLength(car) > PASS_FREE_AHEAD;
    return !behind && !far && Math.abs(left - width) <= side;
  };
  for (const other of cars) {
    if (other.car === car) continue;
    if (busy(other.pose.x, other.pose.z, halfLength(other.car), LANE_HALF_WIDTH + 1)) return false;
  }
  for (const obstacle of obstacles) {
    if (obstacle.owner === car.id) continue;
    const side = LANE_HALF_WIDTH + sideReach(obstacle, pose.heading);
    if (busy(obstacle.x, obstacle.z, obstacle.radius, side)) return false;
  }
  return true;
}

/** Where something is on the way of a car: the distance (m) from its middle, and the side. */
interface OnWay {
  readonly distance: number;
  /** Metres to the right of the lane centre. */
  readonly offset: number;
  readonly heading: number;
}

/** Every stretch of the way that passes the obstacle within `shift` metres beside the lane. */
function onWay(path: readonly Stretch[], obstacle: Obstacle, shift: number): OnWay[] {
  return path.flatMap(({ lane, bounds, start }) => {
    if (clearOf(bounds, obstacle, shift)) return [];
    const { s, offset } = nearestOnLane(lane, obstacle.x, obstacle.z);
    return [{ distance: start + s, offset, heading: lanePose(lane, s).heading }];
  });
}

/** The place `distance` metres ahead of the car on its route, `shift` metres to the left. */
function placeAhead(path: readonly Stretch[], distance: number, shift: number): Pose {
  // The first stretch starts behind the car, so there always is one.
  const { lane, start } = path.findLast(({ start }) => start <= distance) as Stretch;
  const { x, z, heading } = lanePose(lane, distance - start);
  return { x: x + Math.cos(heading) * shift, z: z - Math.sin(heading) * shift, heading };
}

const stands = ({ speed = 0 }: Obstacle) => Math.abs(speed) < STANDING;
/** What a car goes round: a wreck, what lies on the street, and the player's parked car. */
const canGoRound = (obstacle: Obstacle) =>
  stands(obstacle) && (obstacle.wreck === true || (obstacle.player === true && !!obstacle.box));

/** On which side a car goes round, how far at most, and half its length. */
interface Dodge {
  readonly side: 1 | -1;
  readonly most: number;
  readonly half: number;
}

/**
 * REQ-059: the way round the blocking thing on one side, and round everything that lies beside it,
 * such as the other pieces of a trunk. Undefined when it leads off the road.
 */
function wayRound(
  path: readonly Stretch[],
  blocking: Obstacle,
  things: readonly Obstacle[],
  { side, most, half }: Dodge,
): { width: number; until: number } | undefined {
  const reach = most + DODGE_MARGIN;
  // Each thing is in the way of a shift between -right and left.
  const met = things.flatMap((thing) =>
    onWay(path, thing, reach).map(({ distance, offset, heading }) => {
      const room = LANE_HALF_WIDTH + sideReach(thing, heading) + DODGE_MARGIN;
      const [far, near] =
        side > 0 ? [room - offset, -room - offset] : [room + offset, offset - room];
      return { thing, far, near, from: distance - thing.radius, to: distance + thing.radius };
    }),
  );
  let [width, until] = [0, 0];
  for (let grown = true; grown;) {
    grown = false;
    for (const { thing, far, near, from, to } of met) {
      if (to < -half || (thing !== blocking && from > until + half)) continue;
      if (width >= far || width <= near) continue;
      width = far;
      until = Math.max(until, to + PASS_GAP + half);
      grown = true;
    }
    if (width > most) return undefined;
  }
  return { width: side * width, until };
}

/**
 * How fast (m/s) an obstacle comes towards a car that drives with this heading. A person has no
 * known direction. A thrown or sliding car may point anywhere, so it counts with its whole speed.
 */
function closing({ speed = 0, box, wreck }: Obstacle, heading: number) {
  if (!box || wreck) return speed;
  return -speed * Math.cos(box.heading - heading);
}

/** The time (s) that a standing car needs for the first `distance` metres of its way. */
function wayTime(path: readonly Stretch[], distance: number) {
  const acceleration = IDM.maxAcceleration;
  const limits = path.filter(({ start }) => start < distance).map(({ lane }) => lane.speed);
  // It speeds up until it has the lowest limit on this way, as in a street at walking pace.
  const speed = Math.min(Math.sqrt(2 * acceleration * distance), ...limits);
  return distance / speed + speed / (2 * acceleration);
}

/**
 * REQ-059: true when a vehicle that may not stop, the player's or a police car, could come to a car
 * at `pose` from `reach` metres away. The straight line counts: no street is shorter, and so the
 * car also sees whom its own route does not lead to. Streets wind, so the heading says little. Only
 * one that drives away on the street of the car does not count.
 */
function comesNear(pose: Pose, { x, z, radius, speed = 0, box, wreck }: Obstacle, reach: number) {
  const [dx, dz] = [pose.x - x, pose.z - z];
  const distance = Math.hypot(dx, dz);
  if (!box || distance - radius > reach) return false;
  const nearer = Math.sign(speed) * (dx * Math.sin(box.heading) + dz * Math.cos(box.heading));
  const aside = Math.abs(dx * Math.cos(pose.heading) - dz * Math.sin(pose.heading));
  return wreck === true || nearer > -DRIVES_AWAY * distance || aside > OPPOSITE_REACH;
}

/** True when nobody is on the way beside the thing, and nothing comes towards it. */
function wayFree(
  car: TrafficCar,
  pose: Pose,
  path: readonly Stretch[],
  { width, until }: { readonly width: number; readonly until: number },
  placed: readonly Placed[],
  obstacles: readonly Obstacle[],
) {
  const half = halfLength(car);
  const end = until + half;
  const back = end + DODGE_RETURN * Math.abs(width);
  for (const other of placed) {
    if (other.car === car) continue;
    const body = bodyOf(other.car, other.pose);
    const length = body.radius;
    const moving = other.car.speed >= STANDING;
    for (const at of onWay(path, body, width)) {
      const beside = Math.abs(at.offset + width);
      const room = roomBeside(car, body, at.heading);
      if (beside > (moving ? LANE_HALF_WIDTH + 1 : room)) continue;
      const oncoming = Math.cos(other.pose.heading - at.heading) < 0;
      const apart = Math.abs(at.offset);
      // The car that queues behind it follows it.
      if (!oncoming && at.distance < 0 && apart < LANE_HALF_WIDTH) continue;
      // On its own lane the car would meet it at this distance too, or on a narrow road closer
      // than a car is wide.
      if (oncoming && (beside >= apart || (!moving && apart < room))) continue;
      const far = oncoming && moving ? Math.max(back, half + PASS_FREE_AHEAD) : back;
      if (at.distance + length >= -half && at.distance - length <= far) return false;
    }
  }
  // Traffic stops for a passing car (RESERVE_AHEAD), but the player and the police may not. So they
  // must be farther away than they come in the time that the car needs to go round and back.
  const time = wayTime(path, until) + (2 * Math.abs(width)) / SHIFT_SPEED;
  return !obstacles.some((obstacle) => {
    if (obstacle.owner === car.id) return false;
    const pace = Math.abs(obstacle.speed ?? 0);
    if (width > 0 && pace >= STANDING && comesNear(pose, obstacle, back + pace * time)) return true;
    return onWay(path, obstacle, width).some(({ distance, offset, heading }) => {
      const beside = Math.abs(offset + width) - LANE_HALF_WIDTH <= sideReach(obstacle, heading);
      const speed = closing(obstacle, heading);
      const far = speed < STANDING ? end : Math.max(half + PASS_FREE_AHEAD, back + speed * time);
      return beside && distance + obstacle.radius >= -half && distance - obstacle.radius <= far;
    });
  });
}

/** True when the car runs into no wall, tree or parked car on its way beside the thing. */
function wallsFree(
  path: readonly Stretch[],
  { width, until }: { readonly width: number; readonly until: number },
  wall: TrafficInput["wall"],
) {
  if (!wall) return true;
  for (let distance = 0; distance < until; distance += DODGE_STEP) {
    const from = placeAhead(path, distance, width);
    const to = placeAhead(path, Math.min(distance + DODGE_STEP, until), width);
    // The short way round, also over north and on a turning place.
    const turn = to.heading - from.heading;
    const heading = from.heading + Math.atan2(Math.sin(turn), Math.cos(turn));
    if (wall(from, { ...to, heading })) return false;
  }
  return true;
}

/** The desired speed: the lane's limit, lowered early enough for slower lanes ahead. */
function desiredSpeed(path: readonly Stretch[]) {
  let desired = Infinity;
  for (const { lane, start } of path) {
    desired = Math.min(desired, Math.sqrt(lane.speed ** 2 + 2 * ANTICIPATION * Math.max(0, start)));
  }
  return desired;
}

interface Placed {
  readonly car: TrafficCar;
  readonly pose: Pose;
}

/**
 * Obstacles for the other cars: each passing car, and the end of the stretch of the
 * opposite lane it needs, so that oncoming cars stop before it.
 */
function passObstacles(graph: RoadGraph, placed: readonly Placed[]): Obstacle[] {
  const obstacles: Obstacle[] = [];
  for (const { car, pose } of placed) {
    if (!car.pass && car.shift === 0) continue;
    obstacles.push(bodyOf(car, pose));
    // On the right side nobody comes towards it.
    if (!car.pass || car.pass.width < 0 || car.s >= car.pass.until) continue;
    const { width, until, onward } = car.pass;
    const path = stretches(graph, car);
    const ahead = until + halfLength(car) + RESERVE_AHEAD - car.s;
    const { x, z } = placeAhead(onward ? path : path.slice(0, 1), ahead, width);
    obstacles.push({ x, z, radius: 1, owner: car.id });
  }
  return obstacles;
}

/** What limits a car's speed this step. */
interface Limit {
  readonly gap: number;
  readonly leader?: TrafficCar | undefined;
  readonly obstacle?: Obstacle | undefined;
  /** With an obstacle: the bumper gap to the red light ahead; Infinity without one. */
  readonly red?: number;
}

/** Starts a pass of a stalled car when the opposite lane allows it. */
function passCar(
  graph: RoadGraph,
  car: TrafficCar,
  blocker: TrafficCar,
  placed: readonly Placed[],
  obstacles: readonly Obstacle[],
) {
  const width = oppositeWidth(graph, car.lane, car.s);
  if (width === undefined || width < SIDE_CLEAR || blocker.lane !== car.lane) return;
  const until = blocker.s + halfLength(blocker) + PASS_GAP + halfLength(car);
  if (until + RETURN_ROOM > laneAt(graph, car.lane).length) return;
  if (!oppositeFree(car, carPose(graph, car), width, placed, obstacles)) return;
  car.pass = { width, until };
}

/**
 * REQ-059: starts to go round a standing thing on the smaller side that is free, also near the end
 * of a lane and on a junction. Where the car would come back to its lane only behind a stop line,
 * it must be its turn there, and it claims the junction.
 */
function goRound(
  graph: RoadGraph,
  car: TrafficCar,
  blocking: Obstacle,
  path: readonly Stretch[],
  placed: readonly Placed[],
  obstacles: readonly Obstacle[],
  input: TrafficInput,
) {
  const half = halfLength(car);
  const things = obstacles.filter(canGoRound);
  const others = obstacles.filter((obstacle) => !canGoRound(obstacle));
  const pose = carPose(graph, car);
  const opposite = oppositeWidth(graph, car.lane, car.s);
  const left = opposite === undefined ? DODGE_ROOM : Math.max(DODGE_LEFT, opposite + DODGE_ROOM);
  const ways = [
    wayRound(path, blocking, things, { side: 1, most: left, half }),
    wayRound(path, blocking, things, { side: -1, most: DODGE_ROOM, half }),
  ]
    .filter((way) => way !== undefined)
    .sort((a, b) => Math.abs(a.width) - Math.abs(b.width));
  const way = ways.find(
    (one) => wayFree(car, pose, path, one, placed, others) && wallsFree(path, one, input.wall),
  );
  if (!way) return;
  const cars = placed.map((one) => one.car);
  let claim = car.reserved;
  for (const { index, lane, start } of path) {
    const line = start + lane.length;
    const over = way.until > line - half - STOP_GAP;
    if (lane.junction || lane.next.length === 0 || !over || lane.node === car.reserved) continue;
    if (mustStop(graph, cars, car, index, line, input.trafficLightState)) return;
    claim = lane.node;
  }
  car.reserved = claim;
  car.pass = { width: way.width, until: car.s + way.until, onward: true };
}

/** The REQ-028 reactions after the driving step: pass, and the state shown. */
function react(
  graph: RoadGraph,
  car: TrafficCar,
  limit: Limit,
  path: readonly Stretch[],
  placed: readonly Placed[],
  obstacles: readonly Obstacle[],
  dt: number,
  input: TrafficInput,
) {
  const standing = car.speed < STANDING && limit.gap <= BLOCK_REACH;
  const obstacle = standing ? limit.obstacle : undefined;
  // A player at a red light waits as everybody does; nobody goes round them.
  const parked =
    obstacle?.player === true &&
    obstacle.box !== undefined &&
    Math.abs(obstacle.speed ?? 0) < STANDING &&
    (limit.red as number) - limit.gap - 2 * obstacle.radius > LIGHT_REACH;
  const thrown = obstacle?.wreck === true && Math.abs(obstacle.speed ?? 0) < STANDING;
  const wreck = standing && ((limit.leader?.stalled ?? 0) > 0 || thrown);
  car.blocked = parked || wreck ? car.blocked + dt : 0;
  if (!car.pass && car.blocked > BLOCKED_PASS_SECONDS) {
    if (limit.leader) passCar(graph, car, limit.leader, placed, obstacles);
    else goRound(graph, car, obstacle as Obstacle, path, placed, obstacles, input);
  }
  if (car.pass) car.state = "pass";
  else if (car.honking > 0) car.state = "honk";
  else if (standing) car.state = "wait";
  else if (limit.leader && limit.gap <= FOLLOW_REACH) car.state = "follow";
  else car.state = "drive";
}

/**
 * REQ-091: a car that has stood for people long enough asks for its turn, until it drives or waits
 * for something else.
 */
function askForTurn(car: TrafficCar, { gap, obstacle }: Limit, dt: number) {
  const { yielded = 0 } = car;
  if (obstacle && isPerson(obstacle)) car.yielded = car.speed < STANDING ? yielded + dt : yielded;
  else if (car.speed > MOVES || gap < BLOCK_REACH) car.yielded = 0;
  // Who stands at the kerb and is in the way must go first, so the car does not hold them.
  car.asks = yielded > ASK_SECONDS && obstacle?.crosses !== false;
}

/** Moves the car sideways towards the opposite lane while it passes, and back after. */
function steer(car: TrafficCar, dt: number) {
  const pass = car.pass;
  const target = pass && car.s < pass.until ? pass.width : 0;
  const step = SHIFT_SPEED * dt;
  const next =
    target > car.shift ? Math.min(target, car.shift + step) : Math.max(target, car.shift - step);
  car.drift = dt > 0 ? (next - car.shift) / dt : 0;
  car.shift = next;
  if (pass && target === 0 && next === 0) car.pass = undefined;
}

/** REQ-078: what a driver sees on the way ahead; distances (m) count from the front bumper. */
export interface ViewAhead {
  /** The thing asked for, when it is in the way: how far right of the lane centre it is, and the lane there. */
  readonly thing?:
    | {
        readonly gap: number;
        readonly offset: number;
        readonly heading: number;
        /**
         * Metres from the lane centre there to the middle of the road, or to the edge of the lane.
         * The first question on a lane looks at all lanes, so ask only when it matters.
         */
        readonly half: () => number;
      }
    | undefined;
  /** The car ahead; it is searched for when somebody asks, as mostly nobody does. */
  readonly leader?: { readonly car: TrafficCar; readonly gap: number } | undefined;
  /** The next stop line and its light, in the same way. */
  readonly line?: { readonly gap: number; readonly light: LightState } | undefined;
}

/** Where the thing is on the way of the car, and the bumper gap to it; undefined when it is not in the way. */
function meets(path: readonly Stretch[], car: TrafficCar, thing: Obstacle) {
  for (const { index, lane, bounds, start } of path) {
    if (clearOf(bounds, thing, car.shift)) continue;
    const hit = nearestOnLane(lane, thing.x, thing.z);
    if (start + hit.s <= 0 || !inTheWay(lane, hit, thing, car.shift)) continue;
    return { index, lane, hit, gap: start + hit.s - halfLength(car) - thing.radius };
  }
  return undefined;
}

/** REQ-078: the car ahead, the next light, and where `thing` is on the way of the car. */
export function viewAhead(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  lights: TrafficLightState,
  thing?: Obstacle,
): ViewAhead {
  const path = stretches(graph, car);
  const met = thing && meets(path, car, thing);
  return {
    get leader(): ViewAhead["leader"] {
      const { car: next, gap } = leader(graph, cars, car, path);
      return next && { car: next, gap };
    },
    get line(): ViewAhead["line"] {
      const stop = path.find(({ lane }) => !lane.junction && lane.next.length > 0);
      return (
        stop && {
          gap: stop.start + stop.lane.length - halfLength(car),
          light: lightFor(graph, car, stop.index, lights),
        }
      );
    },
    thing: met && {
      ...{ gap: met.gap, offset: met.hit.offset, heading: lanePose(met.lane, met.hit.s).heading },
      half: () => {
        const width = oppositeWidth(graph, met.index, met.hit.s, seenWidths) ?? Infinity;
        return Math.min(LANE_HALF_WIDTH, width / 2);
      },
    },
  };
}

/**
 * REQ-103: a long vehicle leaves the lanes behind it when its rear does. Out of a junction, its claim
 * ends, unless it cannot stand clear of it here.
 */
function pullRear(graph: RoadGraph, car: TrafficCar, trail: readonly number[]) {
  const crossed = (lanes: readonly number[]) => lanes.some((at) => laneAt(graph, at).junction);
  let behind = car.s - REAR_ROOM;
  let first = trail.length;
  while (first > 0 && behind < halfLength(car)) {
    first -= 1;
    behind += laneAt(graph, trail[first] as number).length;
  }
  const left = trail.slice(first);
  car.trail = left;
  const { junction, length, node } = laneAt(graph, car.lane);
  const isOut = crossed(trail) && !crossed(left) && !junction;
  if (isOut && length >= standLength(car) && node !== car.reserved) endClaim(car);
}

function endClaim(car: TrafficCar) {
  car.reserved = undefined;
  car.byLight = false;
}

/** Moves the car `travel` m along its route. False when it has come to the end of the road. */
function moveOn(
  graph: RoadGraph,
  car: TrafficCar,
  travel: number,
  { pick, longWays }: Pick<TrafficInput, "pick" | "longWays">,
): boolean {
  car.s += travel;
  let lane = laneAt(graph, car.lane);
  while (car.s > lane.length) {
    const next = car.route.shift();
    if (next === undefined) return false;
    car.s -= lane.length;
    // The pass of a car ends with the lane: the car turns back at once.
    if (car.pass) car.pass.until = car.pass.onward ? car.pass.until - lane.length : -Infinity;
    car.trail?.push(car.lane);
    car.lane = next;
    car.waited = 0;
    lane = laneAt(graph, next);
    // Out of the junction: the claim ends, unless the car cannot stand clear of it here.
    const clear = !lane.junction && lane.length >= standLength(car);
    if (clear && !car.trail && lane.node !== car.reserved) endClaim(car);
  }
  if (car.trail) pullRear(graph, car, car.trail);
  extendRoute(graph, car, pick, longWays?.get(car.variant));
  return true;
}

/** Moves every car by dt seconds and returns the cars still on the road. */
export function stepTraffic(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  dt: number,
  input: TrafficInput,
): TrafficCar[] {
  const placed = cars.map((car) => ({ car, pose: carPose(graph, car) }));
  const passing = passObstacles(graph, placed);
  const obstacles = passing.length > 0 ? [...input.obstacles, ...passing] : input.obstacles;
  grid.fill(obstacles);
  const onFoot = input.obstacles.filter(({ player, box }) => player === true && !box);
  const kept: TrafficCar[] = [];
  for (const [index, car] of cars.entries()) {
    car.honking = Math.max(0, car.honking - dt);
    if (car.stalled > 0) {
      car.stalled = Math.max(0, car.stalled - dt);
      car.speed = 0;
      car.state = "wait";
      kept.push(car);
      continue;
    }
    // The car has not moved yet in this step, so its pose is the one placed above.
    const { pose } = placed[index] as Placed;
    const beat = input.beat?.(car, pose) ?? 1;
    if (beat === 0) {
      if (moveOn(graph, car, car.speed * dt, input)) kept.push(car);
      continue;
    }
    /** The time (s) for which the car decides now. */
    const time = beat * dt;
    const path = stretches(graph, car);
    const ahead = leader(graph, cars, car, path);
    let limit: Limit = ahead.car ? { gap: ahead.gap, leader: ahead.car } : { gap: Infinity };
    let closing = car.speed - ahead.speed;
    const hold = stopLine(graph, cars, car, path, input.trafficLightState, time);
    const stop = hold.end - halfLength(car);
    let waitsFor = ahead.car?.id;
    const blocked = obstacleGap(car, pose, path, obstacles, Math.min(limit.gap, stop));
    if (stop < limit.gap && stop <= blocked.gap) {
      limit = { gap: stop };
      closing = car.speed;
      waitsFor = hold.by?.id;
    } else if (blocked.gap < limit.gap) {
      limit = { gap: blocked.gap, obstacle: blocked.obstacle, red: hold.by ? Infinity : stop };
      closing = car.speed;
      waitsFor = undefined;
    }
    // Who is beside the way behind the place where the car stops does not matter.
    const slow = blocked.beside < limit.gap ? speedBefore(blocked.beside) : Infinity;
    const desired = Math.min(desiredSpeed(path), slow);
    const acceleration = idmAcceleration(car.speed, desired, limit.gap, closing, IDM);
    car.speed = Math.max(0, car.speed + acceleration * time);
    const travel = Math.min(car.speed * dt, blocked.contactGap);
    if (travel === blocked.contactGap) car.speed = 0;
    if (stop < Infinity && car.speed < 0.5) car.waited += time;
    askForTurn(car, limit, time);
    // Before a red light it would wait anyway, but it cannot come at green either.
    const bars = (walker: Obstacle) => (meets(path, car, walker)?.gap ?? Infinity) <= BLOCK_REACH;
    const barred = car.speed < STANDING && onFoot.some(bars);
    car.barred = barred ? (car.barred ?? 0) + time : 0;
    const held = car.speed < STANDING && waitsFor !== undefined;
    car.waitsFor = held ? waitsFor : undefined;
    car.stood = held ? car.stood + time : 0;
    react(graph, car, limit, path, placed, obstacles, time, input);
    steer(car, dt);
    if (moveOn(graph, car, travel, input)) kept.push(car);
  }
  return kept;
}
