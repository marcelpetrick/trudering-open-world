// SPDX-License-Identifier: GPL-3.0-or-later
import { BENT, CLEAN_WEAR, type DamageState, type WheelName } from "./damage";
import type { CarState } from "./physics";

const DEG = Math.PI / 180;
/** A-35: camber of a dangling wheel, its swing at the wheel pace, and the body sway. */
const DANGLE_CAMBER = 12 * DEG;
const DANGLE_SWING = 5 * DEG;
const SWAY_ROLL = 2 * DEG;
const SWAY_YAW = 1 * DEG;
/** The corner with the dangling wheel sags by this roll. */
const SAG_ROLL = 1.5 * DEG;

/** Share of the way from bent (wear 1) to dangling (wear 2). */
function dangleShare(wear: number): number {
  return Math.min(1, Math.max(0, wear - BENT));
}

/**
 * The visible pose of one wheel at a rolling phase (rad). camber tilts the top inwards; the
 * bent wobble (A-34) stays as it was for wear up to 1.
 */
export function wheelPose(wear: number, phase: number) {
  const bend = Math.min(BENT, wear);
  const dangle = dangleShare(wear);
  return {
    camber: dangle === 0 ? 0 : dangle * (DANGLE_CAMBER + DANGLE_SWING * Math.sin(phase)),
    wobble: (bend * Math.sin(phase) * Math.PI) / 90,
    lift: bend * (1 - Math.cos(phase)) * 0.014,
    shift: bend * Math.sin(phase) * 0.016,
  };
}

/**
 * Body roll (positive lifts the left side) and yaw from dangling wheels (A-35): the corner sags
 * and the body sways at the pace of the wheel turns.
 */
export function bodySway(wheels: Partial<Record<WheelName, number>>, phase: number) {
  let sag = 0;
  let share = 0;
  for (const [name, wear] of Object.entries(wheels)) {
    const dangle = dangleShare(wear);
    sag += (name.endsWith("Left") ? -1 : 1) * dangle * SAG_ROLL;
    share = Math.max(share, dangle);
  }
  if (share === 0) return { roll: 0, yaw: 0 };
  return {
    roll: sag + share * SWAY_ROLL * Math.sin(phase),
    yaw: share * SWAY_YAW * Math.cos(phase),
  };
}

const DRIFT_SPEED = 60 / 3.6;
const DRIFT_ANGLE = (25 * Math.PI) / 180;
const DRIFT_SECONDS = 1.5;

export function hardDrift(speed: number, angle: number): boolean {
  return Math.abs(speed) > DRIFT_SPEED && Math.abs(angle) > DRIFT_ANGLE + 1e-9;
}

export function bendFromDrift(
  state: DamageState,
  speed: number,
  angle: number,
  seconds: number,
): DamageState {
  if (!hardDrift(speed, angle) || seconds <= DRIFT_SECONDS + 1e-9) return state;
  const wear = state.wear ?? CLEAN_WEAR;
  const outer = angle > 0 ? "rearRight" : "rearLeft";
  // A drift is no hit: it bends a straight wheel but never makes it dangle (A-35).
  const bent = Math.max(BENT, wear.wheels[outer] ?? 0);
  return { ...state, wear: { ...wear, wheels: { ...wear.wheels, [outer]: bent } } };
}

export function wheelPull({ wear }: DamageState): number {
  const wheels = wear?.wheels;
  const left = Math.max(wheels?.frontLeft ?? 0, wheels?.rearLeft ?? 0);
  const right = Math.max(wheels?.frontRight ?? 0, wheels?.rearRight ?? 0);
  return ((left - right) * Math.PI) / 60;
}

export function wheelRotation(phase: number, change: number) {
  const next = phase + change;
  const crossed = Math.floor(next);
  return { phase: next - crossed, turns: Math.abs(crossed) };
}

/**
 * The angle between the body and its path, for drift damage. It keeps its sign while a spinning
 * car turns through 90° and slides on backwards: positive when the car slides to its right.
 */
export function driftAngle(car: CarState): number {
  const angle = car.tyres?.slipAngle ?? 0;
  return car.speed < 0 ? 0 - angle : angle;
}
