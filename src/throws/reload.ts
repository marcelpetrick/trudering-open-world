// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-097: the time between two shots, in fixed steps of 1/60 s, so a hidden tab stops it too. A press
 * while it runs is lost. Pure. The game does not use it before the paint shots join it (REQ-097).
 */

/** Two seconds for the tank, and half a second between two balloons of the airplane (REQ-096). */
const LOAD_STEPS = 120;
export const DROP_STEPS = 30;

export interface Reload {
  /** True when it was ready: then one ball leaves, and the loading begins. */
  press(): boolean;
  /** One fixed step; true once, in the step in which it gets ready. */
  step(): boolean;
  /** From 0 right after a shot to 1 when it is ready. */
  readonly share: number;
}

export function createReload(steps = LOAD_STEPS): Reload {
  let left = 0;
  return {
    get share() {
      return 1 - left / steps;
    },
    press() {
      if (left > 0) return false;
      left = steps;
      return true;
    },
    step() {
      if (left === 0) return false;
      left -= 1;
      return left === 0;
    },
  };
}
