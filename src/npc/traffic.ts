// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Traffic cars on the lane graph: car following with the intelligent driver model, give way
 * at junctions (higher road class first, else right before left), traffic lights, and
 * braking for people and the player.
 */
import { CAR_SHAPES } from "./carShapes";
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "./graph";
import { IDM, idmAcceleration } from "./idm";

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
}

/** Something to brake for: a person or the player, as a circle. */
export interface Obstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export type LightState = "red" | "amber" | "green" | "off";

/**
 * The traffic light state for cars arriving at a junction node (by OSM node ID) with the
 * given heading. The street-life module provides the real one.
 */
export type TrafficLightState = (nodeId: number, heading: number) => LightState;

/** No traffic lights anywhere: the stand-in until the street-life module is wired. */
export const lightsOff: TrafficLightState = () => "off";

export interface TrafficInput {
  readonly obstacles: readonly Obstacle[];
  readonly trafficLightState: TrafficLightState;
  /** An integer in [0, count), from the seeded random numbers. */
  pick(count: number): number;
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

export function halfLength(car: TrafficCar): number {
  return (CAR_SHAPES[car.variant]?.length ?? 0) / 2;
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
  const car: TrafficCar = { ...start, route: [], waited: 0, stalled: 0 };
  extendRoute(graph, car, pick);
  return car;
}

export function carPose(graph: RoadGraph, car: TrafficCar): Pose {
  return lanePose(laneAt(graph, car.lane), car.s);
}

interface Stretch {
  readonly index: number;
  readonly lane: Lane;
  /** Distance from the car centre to the start of the lane (negative for its own lane). */
  readonly start: number;
}

function stretches(graph: RoadGraph, car: TrafficCar): Stretch[] {
  const own = laneAt(graph, car.lane);
  const path: Stretch[] = [{ index: car.lane, lane: own, start: -car.s }];
  let start = own.length - car.s;
  for (const index of car.route) {
    if (start > LOOKAHEAD) break;
    const lane = laneAt(graph, index);
    path.push({ index, lane, start });
    start += lane.length;
  }
  return path;
}

/** The bumper gap and speed of the nearest car ahead on the route. */
function leader(cars: readonly TrafficCar[], car: TrafficCar, path: readonly Stretch[]) {
  let gap = Infinity;
  let speed = 0;
  for (const other of cars) {
    if (other === car) continue;
    for (const { index, start } of path) {
      if (other.lane !== index) continue;
      if (index === car.lane && other.s <= car.s) break;
      const distance = start + other.s - halfLength(car) - halfLength(other);
      if (distance < gap) {
        gap = distance;
        speed = other.speed;
      }
      break;
    }
  }
  return { gap, speed };
}

function canStop(car: TrafficCar, distance: number) {
  return car.speed ** 2 / (2 * STOP_BRAKING) <= distance + 0.5;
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
    if (other === car) continue;
    // First come, first served: another car has claimed this junction. A crashed car that
    // holds its claim is passed once the waiting car has run out of patience.
    if (other.reserved === lane.node && (other.stalled === 0 || patient)) return true;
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

/** Bumper gap to the nearest obstacle on the route. */
function obstacleGap(
  car: TrafficCar,
  pose: Pose,
  path: readonly Stretch[],
  obstacles: readonly Obstacle[],
) {
  let gap = Infinity;
  for (const obstacle of obstacles) {
    if (Math.hypot(obstacle.x - pose.x, obstacle.z - pose.z) > LOOKAHEAD) continue;
    for (const { lane, start } of path) {
      const hit = nearestOnLane(lane, obstacle.x, obstacle.z);
      if (Math.abs(hit.offset) > LANE_HALF_WIDTH + obstacle.radius) continue;
      const distance = start + hit.s;
      if (distance <= 0) continue;
      gap = Math.min(gap, distance - halfLength(car) - obstacle.radius);
      break;
    }
  }
  return gap;
}

/** The desired speed: the lane's limit, lowered early enough for slower lanes ahead. */
function desiredSpeed(path: readonly Stretch[]) {
  let desired = Infinity;
  for (const { lane, start } of path) {
    desired = Math.min(desired, Math.sqrt(lane.speed ** 2 + 2 * ANTICIPATION * Math.max(0, start)));
  }
  return desired;
}

/** Moves every car by dt seconds and returns the cars still on the road. */
export function stepTraffic(
  graph: RoadGraph,
  cars: readonly TrafficCar[],
  dt: number,
  input: TrafficInput,
): TrafficCar[] {
  const kept: TrafficCar[] = [];
  for (const car of cars) {
    if (car.stalled > 0) {
      car.stalled = Math.max(0, car.stalled - dt);
      car.speed = 0;
      kept.push(car);
      continue;
    }
    const path = stretches(graph, car);
    const ahead = leader(cars, car, path);
    let gap = ahead.gap;
    let closing = car.speed - ahead.speed;
    const stop = stopLine(graph, cars, car, path, input.trafficLightState, dt) - halfLength(car);
    const blocked = obstacleGap(car, carPose(graph, car), path, input.obstacles);
    if (Math.min(stop, blocked) < gap) {
      gap = Math.min(stop, blocked);
      closing = car.speed;
    }
    const acceleration = idmAcceleration(car.speed, desiredSpeed(path), gap, closing, IDM);
    car.speed = Math.max(0, car.speed + acceleration * dt);
    if (stop < Infinity && car.speed < 0.5) car.waited += dt;
    car.s += car.speed * dt;
    let lane = laneAt(graph, car.lane);
    let gone = false;
    while (car.s > lane.length) {
      const next = car.route.shift();
      if (next === undefined) {
        gone = true;
        break;
      }
      car.s -= lane.length;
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
