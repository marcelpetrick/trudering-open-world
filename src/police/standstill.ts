// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How long a vehicle has been standing on the ground (REQ-095). Only its place counts: the pedal, the
 * speed of the tracks and a turn on the spot do not matter, so a tank that pushes a wall stands. Pure.
 * The game does not use this file yet: that comes when officers pull the player out of a tank (REQ-095).
 */
import { apart, type Spot } from "./footpath";
import { POLICE } from "./rules";

/** A vehicle that is farther than this (m) from where it stopped has moved on. */
export const STANDSTILL_RANGE = 0.5;

export function createStandstill() {
  let anchor: Spot | undefined;
  let count = 0;
  return {
    /** One fixed step of 1/60 s. Returns the seconds since the vehicle stopped. */
    step(at: Spot): number {
      if (!anchor || apart(anchor, at) > STANDSTILL_RANGE) {
        anchor = { x: at.x, z: at.z };
        count = 0;
      } else count += 1;
      return count / POLICE.stepsPerSecond;
    },
    /** Another vehicle, or a new chase: the time starts again. */
    reset(): void {
      anchor = undefined;
      count = 0;
    },
  };
}

export type Standstill = ReturnType<typeof createStandstill>;
