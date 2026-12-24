// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: a car that was hit but still drives goes back to its lane. It steers slowly towards a
 * lane near it, backs up when the turn is too tight or something is in the way, and joins the
 * traffic once it stands on the lane. The tries are bounded: a car that finds no way waits for the
 * tow truck, as a broken one does. Pure state.
 */
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "./graph";

/** A lane at most this far (m) away with this much road (m) left on it and after it can be joined. */
const REACH = 9;
const ROAD_LEFT = 14;
/** It steers for a point this far (m) ahead on the lane. */
const AIM = 5;
const WHEELBASE = 2.6;
const MAX_STEER = 0.6;
/** Speeds in m/s, and how fast (m/s²) it gets there. */
const FORWARDS = 2.5;
const BACKWARDS = 1.5;
const PULL = 1.5;
/** It backs up when the aim lies farther to the side (rad) than this, until it is this much. */
const TOO_TIGHT = 1.1;
const TURNED = 0.55;
/** Seconds that it stands before a thing before it tries the other way. */
const PATIENCE = 0.5;
/** The least time in a gear (s), and how much longer it backs up with each try. */
const GEAR_SECONDS = 1.2;
const LONGER = 0.4;
/** It is on the lane this near to its middle (m) and its direction (rad). */
const ON_LANE = 0.35;
const STRAIGHT = 0.12;
const MOST_GEARS = 9;
const MOST_SECONDS = 40;

/** So many pieces of a street are looked at ahead; the map has pieces of 1 m near crossings. */
const MOST_PIECES = 24;

export interface DriveOn {
  /** The lane it steers for; at the end of a lane the next one. */
  lane: number;
  gear: 1 | -1;
  /** Seconds in this gear, standing before a thing, and in total. */
  inGear: number;
  held: number;
  seconds: number;
  gears: number;
  /** m/s, negative backwards. */
  speed: number;
}

export type DriveStep =
  | { readonly state: "driving" | "failed"; readonly pose: Pose }
  | { readonly state: "joined"; readonly pose: Pose; readonly s: number; readonly shift: number };

/** The turn (rad) from heading `a` to heading `b`, the short way. */
function turnTo(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/** The place `far` m after `s` on a lane and the lanes after it, and how much road (m) is missing. */
function onwards(graph: RoadGraph, index: number, s: number, far: number) {
  let lane = graph.lanes[index] as Lane;
  let left = s + far;
  for (let i = 0; i < MOST_PIECES && left > lane.length; i++) {
    const next = lane.next[0];
    if (next === undefined) break;
    left -= lane.length;
    lane = graph.lanes[next] as Lane;
  }
  return { at: lanePose(lane, Math.min(left, lane.length)), missing: left - lane.length };
}

/** Starts for the nearest lane whose direction suits the car; undefined when none is near. */
export function startDriveOn(graph: RoadGraph, { x, z, heading }: Pose): DriveOn | undefined {
  let best: { lane: number; cost: number } | undefined;
  graph.lanes.forEach((lane, index) => {
    if (lane.junction) return;
    const { s } = nearestOnLane(lane, x, z);
    const at = lanePose(lane, s);
    const away = Math.hypot(at.x - x, at.z - z);
    if (away > REACH) return;
    // A piece that ends behind the car: the road that it has passed does not count.
    const passed = (x - at.x) * Math.sin(at.heading) + (z - at.z) * Math.cos(at.heading);
    if (onwards(graph, index, s, ROAD_LEFT + Math.max(0, passed)).missing > 0) return;
    const cost = away + 3 * Math.abs(turnTo(heading, at.heading));
    if (cost < (best?.cost ?? Infinity)) best = { lane: index, cost };
  });
  if (!best) return undefined;
  const { lane } = best;
  return { lane, gear: 1, inGear: GEAR_SECONDS, held: 0, seconds: 0, gears: 0, speed: 0 };
}

function shift(drive: DriveOn): void {
  drive.gear = drive.gear === 1 ? -1 : 1;
  Object.assign(drive, { inGear: 0, held: 0, speed: 0, gears: drive.gears + 1 });
}

/** One step of `dt` seconds. `blocked` tells whether something is in the way of a move. */
export function stepDriveOn(
  graph: RoadGraph,
  drive: DriveOn,
  pose: Pose,
  dt: number,
  blocked: (from: Pose, to: Pose) => boolean,
): DriveStep {
  let lane = graph.lanes[drive.lane] as Lane;
  const next = lane.next[0];
  if (next !== undefined && nearestOnLane(lane, pose.x, pose.z).s >= lane.length) {
    drive.lane = next;
    lane = graph.lanes[next] as Lane;
  }
  const { s, offset } = nearestOnLane(lane, pose.x, pose.z);
  drive.seconds += dt;
  drive.inGear += dt;
  if (
    Math.abs(offset) <= ON_LANE &&
    Math.abs(turnTo(pose.heading, lanePose(lane, s).heading)) <= STRAIGHT
  )
    return { state: "joined", pose, s, shift: -offset };
  if (drive.seconds > MOST_SECONDS || drive.gears > MOST_GEARS) return { state: "failed", pose };
  const aim = onwards(graph, drive.lane, s, AIM).at;
  const aside = turnTo(pose.heading, Math.atan2(aim.x - pose.x, aim.z - pose.z));
  const forwards = drive.gear === 1;
  if (
    drive.inGear >= GEAR_SECONDS + (forwards ? 0 : LONGER * drive.gears) &&
    Math.abs(aside) > TOO_TIGHT === forwards
  )
    if (forwards || Math.abs(aside) < TURNED) shift(drive);
  const most = drive.gear === 1 ? FORWARDS : -BACKWARDS;
  const speed =
    drive.speed + Math.sign(most - drive.speed) * Math.min(PULL * dt, Math.abs(most - drive.speed));
  const steer = drive.gear * Math.min(MAX_STEER, Math.max(-MAX_STEER, aside));
  const heading = pose.heading + ((speed * Math.tan(steer)) / WHEELBASE) * dt;
  const to = {
    x: pose.x + speed * Math.sin(heading) * dt,
    z: pose.z + speed * Math.cos(heading) * dt,
    heading,
  };
  if (blocked(pose, to)) {
    drive.speed = 0;
    drive.held += dt;
    if (drive.held >= PATIENCE) shift(drive);
    return { state: "driving", pose };
  }
  drive.held = 0;
  drive.speed = speed;
  return { state: "driving", pose: to };
}
