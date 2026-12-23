// SPDX-License-Identifier: GPL-3.0-or-later
/** Steering and speed of the police car (REQ-051): small pure rules of motion. */
import type { Pose } from "../npc/graph";
import { POLICE } from "./rules";

const STEP = 1 / POLICE.stepsPerSecond;
/** Share of the brakes that the car plans with, so that it can still slow down a little late. */
const PLANNED = 0.7;

export interface Motion extends Pose {
  /** m/s, negative while it backs off. */
  readonly speed: number;
}

/** What the car wants: a speed (m/s, signed) and a curvature (1/m, positive turns to the left, +x). */
export interface Drive {
  readonly speed: number;
  readonly curve: number;
}

/** An angle in (-pi, pi]. */
export function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function approach(value: number, target: number, change: number): number {
  return value + Math.min(change, Math.max(-change, target - value));
}

/** The highest speed from which the car still stops within `distance` metres. */
export function brakeSpeed(distance: number, endSpeed = 0): number {
  return Math.sqrt(endSpeed ** 2 + 2 * PLANNED * POLICE.braking * Math.max(0, distance));
}

/**
 * The speed that the bends ahead allow. `headingAt` gives the heading of the way at a distance
 * ahead; the car reads it as far as it needs to brake.
 */
export function bendSpeed(headingAt: (distance: number) => number, speed: number): number {
  const piece = 2 * POLICE.bendStep;
  const reach = piece + speed ** 2 / (2 * PLANNED * POLICE.braking);
  let allowed: number = POLICE.maxSpeed;
  for (let at = 0; at < reach; at += POLICE.bendStep) {
    const turn = Math.abs(wrapAngle(headingAt(at + piece) - headingAt(at)));
    const inBend = Math.sqrt((POLICE.cornering * piece) / Math.max(turn, 1e-6));
    allowed = Math.min(allowed, brakeSpeed(at, inBend));
  }
  return allowed;
}

/** How far to the left of the car's front a target is: an angle in (-pi, pi]. */
export function asideOf(car: Pose, target: { x: number; z: number }): number {
  return wrapAngle(Math.atan2(target.x - car.x, target.z - car.z) - car.heading);
}

/**
 * The way round (1 left, -1 right) to a target behind the car; 0 while it is in front. The car
 * keeps the way round that it began, else it rocks to and fro where the target changes sides.
 */
export function turnSide(aside: number, side: number): number {
  return Math.abs(aside) <= Math.PI / 2 ? 0 : side || Math.sign(aside);
}

/** Steers on a circle through the target ahead, slowly where the circle is tight. */
export function pursue(
  car: Pose,
  target: { x: number; z: number },
  speed: number,
  side = 0,
): Drive {
  const distance = Math.hypot(target.x - car.x, target.z - car.z);
  if (distance < 1) return { speed, curve: 0 };
  const aside = asideOf(car, target);
  const tightest = 1 / POLICE.turnRadius;
  if (Math.abs(aside) > Math.PI / 2) {
    const curve = turnSide(aside, side) * tightest;
    return { speed: Math.min(speed, POLICE.crawlSpeed), curve };
  }
  const curve = Math.max(-tightest, Math.min(tightest, (2 * Math.sin(aside)) / distance));
  const inTurn = Math.sqrt(POLICE.cornering / Math.max(Math.abs(curve), 1e-6));
  return { speed: Math.min(speed, inTurn), curve };
}

/** True when the car cannot turn to the target ahead and has to back off first. */
export function mustBackOff(car: Pose, target: { x: number; z: number }): boolean {
  const near = Math.hypot(target.x - car.x, target.z - car.z) < 2 * POLICE.turnRadius;
  return near && Math.abs(asideOf(car, target)) > POLICE.backAngle;
}

/**
 * Turning on the spot as progress: `turned` is the whole angle covered since the last new place,
 * `counted` the part of it that has counted. Returns the new counted part. Half a turn is the
 * most that a car needs, so more does not count.
 */
export function countTurn(turned: number, counted: number): number {
  const turn = Math.min(Math.PI, turned);
  return turn >= counted + POLICE.turnProgress ? turn : counted;
}

/** One 60 Hz step towards the wanted speed and along the wanted curve, without obstacles. */
export function roll(car: Motion, wanted: Drive, limit = Infinity): Motion {
  // Slowing down uses the brakes, getting faster (also backwards) the engine.
  const slowing = wanted.speed * car.speed < 0 || Math.abs(wanted.speed) < Math.abs(car.speed);
  const rate = slowing ? POLICE.braking : POLICE.acceleration;
  // Braking for a car ahead stops the car; it never drives it backwards.
  const most = Math.max(limit * STEP, -Math.max(0, car.speed));
  const change = Math.min(approach(car.speed, wanted.speed, rate * STEP) - car.speed, most);
  const speed = car.speed + change;
  // The tyres hold a little more than the planned sideways force.
  const grip = (1.2 * POLICE.cornering) / Math.max(speed ** 2, 1e-6);
  const turn = Math.max(-grip, Math.min(grip, wanted.curve)) * speed * STEP;
  const middle = car.heading + turn / 2;
  return {
    x: car.x + speed * Math.sin(middle) * STEP,
    z: car.z + speed * Math.cos(middle) * STEP,
    heading: wrapAngle(car.heading + turn),
    speed,
  };
}
