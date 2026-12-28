// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The canopy of the parachute over time (REQ-071, CR-15): how it leans over the figure, how it falls
 * and when the landing is over. The figure below it has its poses in landingPose.ts, which loads later.
 */
/**
 * Seconds after the feet touch the ground: the knees are bent, the figure begins to rise, it walks
 * again, the canopy begins to shrink, and it is gone.
 */
export const LANDING = { bent: 0.16, rises: 0.26, walks: 0.9, folds: 2.5, gone: 2.9 } as const;

/** Height of the rim of the open canopy above the feet, in metres. */
export const RIM = 2.5;
/** Below this height the feet go ahead, by this much, and the lean goes back, in metres. */
const NEAR = 2;
const AHEAD = 0.15;
/**
 * The canopy lies this far beside the feet, this much lower, flatter and wider. Beside, because
 * the camera is behind the figure: a canopy there would hide the landing.
 */
export const LIES_ASIDE = 2.1;
const LIES_DROP = RIM - 0.02;
const LIES_TALL = 0.08;
const LIES_WIDE = 1.25;
/** Radius of the open canopy, and of the cloth on the ground, in metres. */
export const RADIUS = 1.3;
export const LIES_RADIUS = LIES_WIDE * RADIUS;
/** Where there is no room for the whole cloth, it falls this much smaller and nearer to the feet. */
export const SIZES = [1, 0.7, 0.45] as const;

/** How the canopy falls. */
export interface Fall {
  /** 1 to the left of the figure, -1 to its right. */
  readonly side: 1 | -1;
  /** One of SIZES. */
  readonly size: number;
  /** How much higher the ground is there, in metres. */
  readonly rise: number;
}
export const OPEN_FALL: Fall = { side: 1, size: 1, rise: 0 };

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
export const smooth = (t: number) => t * t * (3 - 2 * t);
/** 0 from NEAR upwards, 1 when the feet touch the ground. */
export const nearGround = (height: number) => smooth(1 - clamp01(height / NEAR));

/** The lean of figure and canopy at a height, and how far the body hangs behind the feet. */
export function hangingBody(lean: number, height: number): { lean: number; back: number } {
  const near = nearGround(height);
  return { lean: lean * (1 - near), back: AHEAD * near };
}

export interface FallenCanopy {
  /** Metres beside and behind the feet, and below its place in the air. */
  readonly aside: number;
  readonly back: number;
  readonly drop: number;
  /** Height and width against the open canopy. */
  readonly tall: number;
  readonly wide: number;
}

/** The canopy `at` seconds after the touch. It slides off the figure first, then it is down. */
export function canopyAt(at: number, size = 1): FallenCanopy {
  const down = clamp01(at / LANDING.walks);
  const off = 1 - (1 - down) ** 3;
  const left = 1 - clamp01((at - LANDING.folds) / (LANDING.gone - LANDING.folds));
  return {
    aside: size * LIES_ASIDE * off,
    back: AHEAD * (1 - off),
    drop: LIES_DROP * down,
    tall: (1 + (LIES_TALL - 1) * down) * left,
    wide: (1 + (size * LIES_WIDE - 1) * down) * left,
  };
}
