// SPDX-License-Identifier: GPL-3.0-or-later
/** A damped spring for the body of the car: pitch and roll follow the accelerations (visual only). */

export interface BodyMotion {
  /** Positive lifts the nose, in radians. */
  readonly pitch: number;
  readonly pitchRate: number;
  /** Positive lifts the left side, in radians. */
  readonly roll: number;
  readonly rollRate: number;
}

export const restingBody: BodyMotion = { pitch: 0, pitchRate: 0, roll: 0, rollRate: 0 };

const DEG = Math.PI / 180;
/** Radians of body angle per m/s² of acceleration. */
const PITCH_GAIN = 0.009;
const ROLL_GAIN = 0.012;
const MAX_PITCH = 5 * DEG;
const MAX_ROLL = 7 * DEG;
const OMEGA = 2 * Math.PI * 1.5;
const ZETA = 0.6;
/** Largest spring step in seconds: at 0.25 s the spring would diverge. */
const MAX_STEP = 1 / 60;
const MAX_SUBSTEPS = 120;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function spring(angle: number, rate: number, target: number, dt: number): [number, number] {
  const nextRate = rate + (OMEGA * OMEGA * (target - angle) - 2 * ZETA * OMEGA * rate) * dt;
  return [angle + nextRate * dt, nextRate];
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
): BodyMotion {
  if (dt <= 0) return motion;
  // A crash stops the car in one tick; the angle limits keep that spike in bounds.
  const pitchTarget = clamp(PITCH_GAIN * longAccel, -MAX_PITCH, MAX_PITCH);
  const rollTarget = clamp(ROLL_GAIN * latAccel, -MAX_ROLL, MAX_ROLL);
  const steps = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(dt / MAX_STEP - 1e-9)));
  const step = dt / steps;
  let { pitch, pitchRate, roll, rollRate } = motion;
  for (let index = 0; index < steps; index++) {
    [pitch, pitchRate] = spring(pitch, pitchRate, pitchTarget, step);
    [roll, rollRate] = spring(roll, rollRate, rollTarget, step);
  }
  return { pitch, pitchRate, roll, rollRate };
}
