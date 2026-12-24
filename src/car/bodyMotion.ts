// SPDX-License-Identifier: GPL-3.0-or-later
/** A damped spring for the body of the car: pitch and roll follow the accelerations (visual only). */
import { redHatchback, type Suspension } from "./spec";

export interface BodyMotion {
  /** Positive lifts the nose, in radians. */
  readonly pitch: number;
  readonly pitchRate: number;
  /** Positive lifts the left side, in radians. */
  readonly roll: number;
  readonly rollRate: number;
}

export const restingBody: BodyMotion = { pitch: 0, pitchRate: 0, roll: 0, rollRate: 0 };

/** Largest spring step in seconds: at 0.25 s the spring would diverge. */
const MAX_STEP = 1 / 60;
const MAX_SUBSTEPS = 120;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function spring(
  angle: number,
  rate: number,
  target: number,
  dt: number,
  { frequency, damping }: Suspension,
): [number, number] {
  const omega = 2 * Math.PI * frequency;
  const nextRate = rate + (omega * omega * (target - angle) - 2 * damping * omega * rate) * dt;
  return [angle + nextRate * dt, nextRate];
}

interface GroundPose {
  readonly heave: number;
  readonly pitch: number;
  readonly roll: number;
}

export interface GroundMotion extends BodyMotion {
  readonly heave: number;
  readonly heaveRate: number;
}

/** Spring the body towards the height and slope at the four tyre contacts. */
export function stepGroundMotion(
  motion: GroundMotion | undefined,
  target: GroundPose,
  dt: number,
  suspension: Suspension = redHatchback.suspension,
): GroundMotion {
  if (!motion || dt <= 0) return { ...target, heaveRate: 0, pitchRate: 0, rollRate: 0 };
  const steps = substeps(dt);
  let { heave, heaveRate, pitch, pitchRate, roll, rollRate } = motion;
  const step = dt / steps;
  for (let index = 0; index < steps; index++) {
    [heave, heaveRate] = spring(heave, heaveRate, target.heave, step, suspension);
    [pitch, pitchRate] = spring(pitch, pitchRate, target.pitch, step, suspension);
    [roll, rollRate] = spring(roll, rollRate, target.roll, step, suspension);
  }
  return { heave, heaveRate, pitch, pitchRate, roll, rollRate };
}

/** How fast (1/s) the body comes to its path in the air, and how fast the nose turns to it. */
const AIR_RATE = 10;
const NOSE_RATE = 4;
/** The springs take this many times the speed (m/s) that would push them all the way in. */
const SQUASH = 1.5;

/**
 * REQ-067: the body in the air. It keeps to its path, its nose follows the path, and it levels out.
 * It comes down at most so fast that the springs can take it, for the picture of the landing.
 */
export function stepAirMotion(
  motion: GroundMotion | undefined,
  path: { readonly y: number; readonly climb: number; readonly pitch: number },
  dt: number,
  droop: number,
  { frequency }: Suspension,
): GroundMotion {
  const { y, climb, pitch } = path;
  const before = motion ?? { heave: y, pitch, roll: 0 };
  const near = Math.exp(-AIR_RATE * dt);
  const nose = Math.exp(-NOSE_RATE * dt);
  return {
    heave: y + (before.heave + climb * dt - y) * near,
    heaveRate: Math.max(climb, -SQUASH * droop * 2 * Math.PI * frequency),
    pitch: pitch + (before.pitch - pitch) * nose,
    pitchRate: 0,
    roll: before.roll * nose,
    rollRate: 0,
  };
}

function substeps(dt: number): number {
  return Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(dt / MAX_STEP - 1e-9)));
}

function limitedSpring(
  angle: number,
  rate: number,
  target: number,
  limit: number,
  dt: number,
  suspension: Suspension,
): [number, number] {
  const [next, nextRate] = spring(angle, rate, target, dt, suspension);
  const bounded = clamp(next, -limit, limit);
  return [bounded, next === bounded ? nextRate : 0];
}

/**
 * Advance the spring by dt seconds. longAccel is the forward acceleration and latAccel the
 * acceleration to the left, both in m/s².
 */
export function stepBodyMotion(
  motion: BodyMotion,
  longAccel: number,
  latAccel: number,
  dt: number,
  suspension: Suspension = redHatchback.suspension,
): BodyMotion {
  if (dt <= 0) return motion;
  // A crash stops the car in one tick; the angle limits keep that spike in bounds.
  const { maxPitch, maxRoll } = suspension;
  const pitchTarget = clamp(suspension.pitchPerAccel * longAccel, -maxPitch, maxPitch);
  const rollTarget = clamp(suspension.rollPerAccel * latAccel, -maxRoll, maxRoll);
  const steps = substeps(dt);
  const step = dt / steps;
  let { pitch, pitchRate, roll, rollRate } = motion;
  for (let index = 0; index < steps; index++) {
    [pitch, pitchRate] = limitedSpring(pitch, pitchRate, pitchTarget, maxPitch, step, suspension);
    [roll, rollRate] = limitedSpring(roll, rollRate, rollTarget, maxRoll, step, suspension);
  }
  return { pitch, pitchRate, roll, rollRate };
}
