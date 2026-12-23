// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic cars on the lane graph: car following with the intelligent driver model, give way
 * at junctions (higher road class first, else right before left), traffic lights, and
 * braking for people and the player. On top of it each car has a small state machine
 * (REQ-028): it passes a standing obstacle on the opposite lane and honks at the player.
 */
import { CAR_SHAPES } from "./carShapes";
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "./graph";
import { IDM, idmAcceleration } from "./idm";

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
  /** Index into CAR_SHAPES. */
  readonly variant: number;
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
  state: CarState;
  /** Distance to the left of the lane centre in m (passing). */
  shift: number;
  /** Sideways speed in m/s, positive to the left. */
  drift: number;
  pass?: Pass | undefined;
  /** Seconds standing behind a standing obstacle (a wreck or the player's parked car). */
  blocked: number;
  /** Seconds standing behind the player (car or walker). */
  blockedByPlayer: number;
  /** True once the car has honked at the player who blocks it now. */
  honked: boolean;
  /** Seconds left in the honk state. */
  honking: number;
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
  /** Called once when a car honks at the player (REQ-028). */
  onHonk?(car: TrafficCar): void;
  /** Returns something when a house, a tree or a parked car is in the way of a move (REQ-059). */
  wall?: (from: Pose, to: Pose) => object | undefined;
}

/** How far ahead a car looks for cars, stop lines and obstacles, in m. */
const LOOKAHEAD = 70;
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
/** Braking used to decide whether a car can still stop for a light, in m/s². */
const STOP_BRAKING = 4;
/** A car claims the junction when it could no longer stop this many steps later. */
const CLAIM_STEPS = 2;
/** Braking used to slow down for slower lanes ahead, in m/s². */
const ANTICIPATION = 1.5;

// REQ-028 (A-25: first guesses, to be tuned).
/** A car blocked this long (s) by a standing obstacle passes it when it can. */
export const BLOCKED_PASS_SECONDS = 3;
/** A car blocked this long (s) by the player honks. */
export const HONK_AFTER_SECONDS = 2;
/** The opposite lane must be free this far (m) ahead of the front bumper to pass. */
export const PASS_FREE_AHEAD = 40;
/** Below this speed (m/s) a car or obstacle stands. */
const STANDING = 0.5;
/** An obstacle within this bumper gap (m) of a standing car blocks it. */
const BLOCK_REACH = 8;
/** A car is in the honk state this long (s). */
const HONK_SECONDS = 1;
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
/** The most a car turns (rad) while it moves sideways. */
const MAX_TURN = 0.35;
/** A leading car within this bumper gap (m) is followed. */
const FOLLOW_REACH = 40;

export function halfLength(car: TrafficCar): number {
  return (CAR_SHAPES[car.variant]?.length ?? 0) / 2;
}

function halfWidth(car: TrafficCar): number {
  return (CAR_SHAPES[car.variant]?.width ?? 0) / 2;
}

/** The car at its place, as other cars go round it. */
function bodyOf(car: TrafficCar, { x, z, heading }: Pose) {
  const box = { heading, halfLength: halfLength(car), halfWidth: halfWidth(car) };
  return { x, z, radius: box.halfLength, box, owner: car.id };
}

function laneAt(graph: RoadGraph, index: number): Lane {
  return graph.lanes[index] as Lane;
}

/** Adds lanes to the route until it reaches past the lookahead or a dead end. */
export function extendRoute(graph: RoadGraph, car: TrafficCar, pick: (count: number) => number) {
  let last = laneAt(graph, car.route.at(-1) ?? car.lane);
  let ahead = laneAt(graph, car.lane).length - car.s;
  for (const index of car.route) ahead += laneAt(graph, index).length;
  while (ahead < LOOKAHEAD + 20 && last.next.length > 0) {
    const index = last.next[pick(last.next.length)] ?? 0;
    car.route.push(index);
    last = laneAt(graph, index);
    ahead += last.length;
  }
}

export function createCar(
  graph: RoadGraph,
  start: Pick<TrafficCar, "id" | "lane" | "s" | "speed" | "variant" | "paint">,
  pick: (count: number) => number,
): TrafficCar {
  const car: TrafficCar = {
    ...start,
    route: [],
    waited: 0,
    stalled: 0,
    state: "drive",
    shift: 0,
    drift: 0,
    blocked: 0,
    blockedByPlayer: 0,
    honked: false,
    honking: 0,
  };
  extendRoute(graph, car, pick);
  return car;
}

/** The car's place: on its lane, moved `shift` metres to the left while it passes. */
export function carPose(graph: RoadGraph, car: TrafficCar): Pose {
  const pose = lanePose(laneAt(graph, car.lane), car.s);
  if (car.shift === 0 && car.drift === 0) return pose;
  // The left-hand normal of the heading (sin h, cos h) is (cos h, -sin h).
  const turn = Math.min(
    MAX_TURN,
    Math.max(-MAX_TURN, Math.atan2(car.drift, Math.max(car.speed, 1))),
  );
  return {
    x: pose.x + Math.cos(pose.heading) * car.shift,
    z: pose.z - Math.sin(pose.heading) * car.shift,
    heading: pose.heading + turn,
  };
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

/** The bumper gap, speed and car of the nearest car ahead on the route. */
function leader(cars: readonly TrafficCar[], car: TrafficCar, path: readonly Stretch[]) {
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
  }
  return { gap, speed, car: found };
}

function canStop(car: TrafficCar, distance: number) {
  return car.speed ** 2 / (2 * STOP_BRAKING) <= distance + 0.5;
}

/** The approach lane the car is on or comes to next, or undefined before a dead end. */
function approachOf(graph: RoadGraph, car: TrafficCar) {
  return [car.lane, ...car.route].find((lane) => !laneAt(graph, lane).junction);
}

/** The junction node the car comes to next, or undefined before a dead end. */
function nodeAhead(graph: RoadGraph, car: TrafficCar) {
  const index = approachOf(graph, car);
  return index === undefined ? undefined : laneAt(graph, index).node;
}

/**
 * True when the other car is behind this one on the approach `index` or comes to it. It cannot
 * get past, so its claim of the junction must not hold this car: both would stand for good.
 */
function queuesBehind(graph: RoadGraph, car: TrafficCar, other: TrafficCar, index: number) {
  if (car.lane !== index || approachOf(graph, other) !== index) return false;
  return other.lane !== index || other.s < car.s;
}

/**
 * True when both cars have waited long enough, and the other one stands in a junction and waits
 * for the junction this car stands in. The car with the lower number then goes first, or both
 * would stand there for good.
 */
function goesFirst(graph: RoadGraph, car: TrafficCar, other: TrafficCar) {
  if (car.id > other.id || car.waited <= PATIENCE || other.waited <= PATIENCE) return false;
  const [here, there] = [laneAt(graph, car.lane), laneAt(graph, other.lane)];
  if (!here.junction || !there.junction) return false;
  return nodeAhead(graph, other) === here.node;
}

const isStuck = (car: TrafficCar) => car.blocked > BLOCKED_PASS_SECONDS && !car.pass;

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

/** True if the car must stop at the end of the approach lane `index`. */
function mustStop(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  index: number,
  distance: number,
  lights: TrafficLightState,
) {
  const lane = laneAt(graph, index);
  if (!canStop(car, distance - halfLength(car))) return false;
  const heading = lanePose(lane, lane.length).heading;
  const light = lights(graph.nodeIds[lane.node] ?? -1, heading);
  if (light === "red" || light === "amber") return true;
  const patient = car.waited <= PATIENCE + (car.id % 4) * 0.7;
  for (const other of cars) {
    if (other === car || goesFirst(graph, car, other)) continue;
    if (!patient && getsPast(graph, cars, car, other)) continue;
    // First come, first served: another car has claimed this junction. A crashed car that
    // holds its claim is passed once the waiting car has run out of patience.
    const claimed = other.reserved === lane.node && !queuesBehind(graph, car, other, index);
    if (claimed && (other.stalled === 0 || patient)) return true;
    const at = laneAt(graph, other.lane);
    // A car crossing the junction from another approach keeps it busy.
    if (at.junction && at.node === lane.node && at.from !== index) return true;
    if (!patient || !lane.yieldTo.includes(other.lane)) continue;
    const remaining = at.length - other.s;
    if (remaining < YIELD_REACH && (other.speed > 0.5 || remaining < WAITING_REACH)) return true;
  }
  return false;
}

/** Distance to the stop line ahead, or Infinity when the car may go on. */
function stopLine(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  car: TrafficCar,
  path: readonly Stretch[],
  lights: TrafficLightState,
  dt: number,
) {
  for (const { index, lane, start } of path) {
    if (lane.junction) continue;
    const end = start + lane.length;
    if (end > STOP_CHECK || lane.next.length === 0) return Infinity;
    if (car.reserved === lane.node) return Infinity;
    if (mustStop(graph, cars, car, index, end, lights)) return end;
    // Claim the junction at the last step where the car can still stop. Until then it keeps
    // checking the give-way rules; a car that comes later sees the claim while it can stop.
    if (!canStop(car, end - halfLength(car) - car.speed * dt * CLAIM_STEPS)) {
      car.reserved = lane.node;
    }
    return Infinity;
  }
  return Infinity;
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

/** Bumper gap to the nearest obstacle, and to the first obstacle that limits forward travel. */
function obstacleGap(
  car: TrafficCar,
  pose: Pose,
  path: readonly Stretch[],
  obstacles: readonly Obstacle[],
  shift = car.shift,
) {
  let gap = Infinity;
  let contactGap = Infinity;
  let nearest: Obstacle | undefined;
  for (const obstacle of obstacles) {
    if (obstacle.owner === car.id) continue;
    const dx = obstacle.x - pose.x;
    const dz = obstacle.z - pose.z;
    if (dx * dx + dz * dz > LOOKAHEAD * LOOKAHEAD) continue;
    for (const { lane, bounds, start } of path) {
      // Most people are on a sidewalk away from the route: a cheap test spares the exact one.
      if (clearOf(bounds, obstacle, shift)) continue;
      const hit = nearestOnLane(lane, obstacle.x, obstacle.z);
      if (!inTheWay(lane, hit, obstacle, shift)) continue;
      const distance = start + hit.s;
      if (distance <= 0) continue;
      const carFront = distance - halfLength(car);
      let free = carFront - obstacle.radius;
      if (obstacle.stopAtContact) {
        const lanePoint = lanePose(lane, hit.s);
        const { heading } = lanePoint;
        const along =
          (obstacle.x - lanePoint.x) * Math.sin(heading) +
          (obstacle.z - lanePoint.z) * Math.cos(heading);
        const reach = sideReach(obstacle, heading + Math.PI / 2);
        // A projection clamped to a lane endpoint may be far from the cloth.
        if (Math.abs(along) > reach) continue;
        free = carFront + along - reach;
        // A car already over the cloth when it unfolds can clear it.
        if (free < -1e-8) break;
        contactGap = Math.min(contactGap, Math.max(0, free));
      }
      if (free < gap) {
        gap = free;
        nearest = obstacle;
      }
      break;
    }
  }
  return { gap, obstacle: nearest, contactGap };
}

/** The distance to the opposite lane centre of each lane (undefined: none), per graph. */
const opposites = new WeakMap<RoadGraph, Map<number, number | undefined>>();

/**
 * The distance to the centre of the opposite lane, to the left of the car, or undefined on
 * a one-way road. Found once per lane at the place where a car first asks.
 */
export function oppositeWidth(graph: RoadGraph, laneIndex: number, s: number) {
  let known = opposites.get(graph);
  if (!known) {
    known = new Map();
    opposites.set(graph, known);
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

/** True when nobody is on the way beside the thing, and no car comes towards it. */
function wayFree(
  car: TrafficCar,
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
  return !obstacles.some((obstacle) => {
    if (obstacle.owner === car.id) return false;
    return onWay(path, obstacle, width).some(({ distance, offset, heading }) => {
      const beside = Math.abs(offset + width) - LANE_HALF_WIDTH <= sideReach(obstacle, heading);
      return beside && distance + obstacle.radius >= -half && distance - obstacle.radius <= end;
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
  const opposite = oppositeWidth(graph, car.lane, car.s);
  const left = opposite === undefined ? DODGE_ROOM : Math.max(DODGE_LEFT, opposite + DODGE_ROOM);
  const ways = [
    wayRound(path, blocking, things, { side: 1, most: left, half }),
    wayRound(path, blocking, things, { side: -1, most: DODGE_ROOM, half }),
  ]
    .filter((way) => way !== undefined)
    .sort((a, b) => Math.abs(a.width) - Math.abs(b.width));
  const way = ways.find(
    (one) => wayFree(car, path, one, placed, others) && wallsFree(path, one, input.wall),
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

/** The REQ-028 reactions after the driving step: honk, pass, and the state shown. */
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
  const byPlayer = obstacle?.player === true;
  const parked = byPlayer && obstacle.box !== undefined && Math.abs(obstacle.speed ?? 0) < STANDING;
  const thrown = obstacle?.wreck === true && Math.abs(obstacle.speed ?? 0) < STANDING;
  const wreck = standing && ((limit.leader?.stalled ?? 0) > 0 || thrown);
  car.blockedByPlayer = byPlayer ? car.blockedByPlayer + dt : 0;
  if (!byPlayer) car.honked = false;
  if (car.blockedByPlayer > HONK_AFTER_SECONDS && !car.honked) {
    car.honked = true;
    car.honking = HONK_SECONDS;
    input.onHonk?.(car);
  }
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

/** Moves the car sideways towards the opposite lane while it passes, and back after. */
function steer(car: TrafficCar, dt: number) {
  const pass = car.pass;
  const target = pass && car.s < pass.until ? pass.width : 0;
  const step = SHIFT_SPEED * dt;
  const next =
    target > car.shift ? Math.min(target, car.shift + step) : Math.max(target, car.shift - step);
  car.drift = (next - car.shift) / dt;
  car.shift = next;
  if (pass && target === 0 && next === 0) car.pass = undefined;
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
    const path = stretches(graph, car);
    const ahead = leader(cars, car, path);
    let limit: Limit = ahead.car ? { gap: ahead.gap, leader: ahead.car } : { gap: Infinity };
    let closing = car.speed - ahead.speed;
    const stop = stopLine(graph, cars, car, path, input.trafficLightState, dt) - halfLength(car);
    // The car has not moved yet in this step, so its pose is the one placed above.
    const blocked = obstacleGap(car, (placed[index] as Placed).pose, path, obstacles);
    if (stop < limit.gap && stop <= blocked.gap) {
      limit = { gap: stop };
      closing = car.speed;
    } else if (blocked.gap < limit.gap) {
      limit = { gap: blocked.gap, obstacle: blocked.obstacle };
      closing = car.speed;
    }
    const acceleration = idmAcceleration(car.speed, desiredSpeed(path), limit.gap, closing, IDM);
    car.speed = Math.max(0, car.speed + acceleration * dt);
    const travel = Math.min(car.speed * dt, blocked.contactGap);
    if (travel === blocked.contactGap) car.speed = 0;
    if (stop < Infinity && car.speed < 0.5) car.waited += dt;
    react(graph, car, limit, path, placed, obstacles, dt, input);
    steer(car, dt);
    car.s += travel;
    let lane = laneAt(graph, car.lane);
    let gone = false;
    while (car.s > lane.length) {
      const next = car.route.shift();
      if (next === undefined) {
        gone = true;
        break;
      }
      car.s -= lane.length;
      // The pass of a car ends with the lane: the car turns back at once.
      if (car.pass) car.pass.until = car.pass.onward ? car.pass.until - lane.length : -Infinity;
      car.lane = next;
      car.waited = 0;
      lane = laneAt(graph, next);
      // Out of the junction: the claim ends.
      if (!lane.junction && lane.node !== car.reserved) car.reserved = undefined;
    }
    if (gone) continue;
    extendRoute(graph, car, input.pick);
    kept.push(car);
  }
  return kept;
}
