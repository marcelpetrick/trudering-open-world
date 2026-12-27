// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-067: which jumps a crowd cheers, and how loud. Every jump over a ramp counts; a longer one is
 * louder. Bounces, bumps, kerbs and a way beside a ramp do not count.
 */
import { leftRamp, type Ramp } from "../street/ramps";
import { GRAVITY } from "./flight";
import type { CarState } from "./physics";

/** The vehicle has just left the ground: where it stood in the step before, and how it flies now. */
export interface TakeOff {
  readonly from: Pick<CarState, "x" | "z">;
  readonly car: CarState;
}

/** A shorter jump (m) is only a hop, as for the note about the jump (src/ui/jumpNotice.ts). */
const HOP = 3;
/** The level of the crowd at a short and at a long jump (m), and in between on a straight line. */
const SHORT = { length: 5, level: 0.4 } as const;
const LONG = { length: 45, level: 1 } as const;
/** The level for players who ask for calm, at every length. */
const CALM_LEVEL = 0.25;

/** How far (m) a vehicle flies from here, over ground that is as low as the ground under it. */
export function jumpLength({ speed, flight }: Pick<CarState, "speed" | "flight">): number {
  if (!flight) return 0;
  const { climb, above } = flight;
  return (Math.abs(speed) * (climb + Math.sqrt(climb ** 2 + 2 * GRAVITY * above))) / GRAVITY;
}

/** The level of the crowd (0 to 1) for a jump of this length. */
export function cheerLevel(length: number, calm: boolean): number {
  if (calm) return CALM_LEVEL;
  const share = (length - SHORT.length) / (LONG.length - SHORT.length);
  return SHORT.level + (LONG.level - SHORT.level) * Math.min(Math.max(share, 0), 1);
}

export function createRampCheers(options: {
  readonly ramps: readonly Ramp[];
  /** The player asks for calm. */
  readonly calm: () => boolean;
  /** The player sits at the wheel: a car that rolls alone gets no crowd. */
  readonly drives: () => boolean;
  readonly cheer: (level: number) => void;
}) {
  return {
    takeOff({ from, car }: TakeOff) {
      if (!leftRamp(options.ramps, from, car) || !options.drives()) return;
      const length = jumpLength(car);
      if (length < HOP) return;
      options.cheer(cheerLevel(length, options.calm()));
    },
  };
}
