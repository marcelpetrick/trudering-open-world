// SPDX-License-Identifier: GPL-3.0-or-later
import { CLEAN_WEAR, type DamageState } from "./damage";

const DRIFT_SPEED = 60 / 3.6;
const DRIFT_ANGLE = (25 * Math.PI) / 180;
const DRIFT_SECONDS = 1.5;

export function bendFromDrift(
  state: DamageState,
  speed: number,
  angle: number,
  seconds: number,
): DamageState {
  if (
    Math.abs(speed) <= DRIFT_SPEED ||
    Math.abs(angle) <= DRIFT_ANGLE + 1e-9 ||
    seconds <= DRIFT_SECONDS + 1e-9
  )
    return state;
  const wear = state.wear ?? CLEAN_WEAR;
  const outer = angle > 0 ? "rearRight" : "rearLeft";
  return { ...state, wear: { ...wear, wheels: { ...wear.wheels, [outer]: 1 } } };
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

/** Estimate the rear slip angle from the lateral acceleration the tyres cannot supply. */
export function driftAngle(
  speed: number,
  steer: number,
  maxSteer: number,
  grip: number,
  wheelbase: number,
): number {
  const requested = (Math.abs(speed) ** 2 * Math.tan(Math.abs(steer) * maxSteer)) / wheelbase;
  return (
    Math.sign(steer) * Math.atan2(Math.max(0, requested - grip) * 0.5, Math.max(1, Math.abs(speed)))
  );
}
