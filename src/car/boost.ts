// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-085: the boost of a vehicle: when it runs, how much charge is left, and how much it adds. Pure
 * state, one step of 1/60 s at a time. The charge is a whole number, so nothing drifts.
 */
import type { CarInput, CarState } from "./physics";

export const BOOST = {
  /** So many times the normal acceleration, as far as the tyres hold. */
  factor: 5,
  /** A full charge lasts 300 steps (5 s) and comes back in 1,200 steps (20 s). */
  full: 1200,
  drain: 4,
  fill: 1,
  /** Least charge for a new start (5 %), so that an empty boost does not stutter. */
  least: 60,
  /** Least gas pedal. */
  gas: 0.1,
} as const;

export interface BoostState {
  readonly charge: number;
  /** The vehicle drives this step with boost. */
  readonly active: boolean;
  /** It ran empty, and the key is still held. */
  readonly locked: boolean;
}

export const FULL_BOOST: BoostState = { charge: BOOST.full, active: false, locked: false };

/** The boost as the driving sees it (src/game/driving.ts); boostFeature.ts makes it. */
export interface BoostPedal {
  /** A finger holds the touch button. That is full gas too: one thumb cannot hold two buttons. */
  readonly gas: boolean;
  /** What the display shows of the charge. */
  readonly reading: ReturnType<typeof boostReading>;
  /** One step at the wheel: the input, with the boost while it runs. */
  step(car: CarState, input: CarInput): CarInput;
}

/** `free`: the player drives, the vehicle is no wreck, and the police do not hold it. */
export function canBoost(car: CarState, input: CarInput, free: boolean): boolean {
  const { throttle, brake, handbrake } = input;
  const forwards = (car.drive?.gear ?? 1) > 0;
  return free && forwards && !car.flight && !brake && !handbrake && throttle >= BOOST.gas;
}

/** One step with the key held or not. It recharges in every step without boost. */
export function stepBoost(state: BoostState, held: boolean, can: boolean): BoostState {
  const locked = held && state.locked;
  const enough = state.charge >= (state.active ? BOOST.drain : BOOST.least);
  if (held && can && !locked && enough) {
    const charge = state.charge - BOOST.drain;
    // Less than one more step is empty, so the lock never waits for a rest.
    return { charge, active: true, locked: charge < BOOST.drain };
  }
  const charge = Math.min(BOOST.full, state.charge + BOOST.fill);
  if (charge === state.charge && !state.active && locked === state.locked) return state;
  return { charge, active: false, locked };
}

/** The charge after so many steps in which nobody drove the vehicle (REQ-104). */
export function restBoost(state: BoostState, steps: number): BoostState {
  if (steps <= 0) return state;
  const charge = Math.min(BOOST.full, state.charge + steps * BOOST.fill);
  return { charge, active: false, locked: false };
}

/**
 * The acceleration (m/s²) with boost: `normal` is the one without it on flat ground, `limit` what
 * the tyres hold. A vehicle that slows down, as in the pause of a shift, gets nothing.
 */
export function boostedAcceleration(normal: number, limit: number): number {
  return normal <= 0 ? normal : Math.max(normal, Math.min(BOOST.factor * normal, limit));
}

/** For the gauge: the share of the charge from 0 to 1, and its state. */
export function boostReading({ charge, active, locked }: BoostState): {
  readonly share: number;
  readonly state: "ready" | "active" | "empty";
} {
  const state = active ? "active" : locked || charge < BOOST.least ? "empty" : "ready";
  return { share: charge / BOOST.full, state };
}
