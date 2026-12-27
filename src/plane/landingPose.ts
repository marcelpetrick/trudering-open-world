// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The figure under the parachute and its landing (REQ-071, CR-15), as pure poses over time. Both
 * start from the pose of the standing walker, `base`, so the walk goes on without a jump. The game
 * does not call this yet: it waits for the module of the flight.
 */
import { ANKLE_HEIGHT, SIDES } from "../character/dimensions";
import { createFigurePose, lerpPose, type FigurePose } from "../character/pose";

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
/** The hips hang lower than they stand, so the knees are a little bent, in metres. */
const HANG_DROP = 0.04;
/** The knees bend this far: from 4 m/s to a stop in 0.16 s, in metres. */
const KNEE_BEND = 0.32;
/**
 * The canopy lies this far beside the feet, this much lower, flatter and wider. Beside, because
 * the camera is behind the figure: a canopy there would hide the landing.
 */
export const LIES_ASIDE = 2.1;
const LIES_DROP = RIM - 0.02;
const LIES_TALL = 0.08;
const LIES_WIDE = 1.25;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Fast at first and slower to the end, as something that is braked. */
const brake = (t: number) => t * (2 - t);
/** 0 from NEAR upwards, 1 when the feet touch the ground. */
const nearGround = (height: number) => smooth(1 - clamp01(height / NEAR));

/** The lean of figure and canopy at a height, and how far the body hangs behind the feet. */
export function hangingBody(lean: number, height: number): { lean: number; back: number } {
  const near = nearGround(height);
  return { lean: lean * (1 - near), back: AHEAD * near };
}

/** High in the air: hands at the lines, legs loose with the toes down. */
const dangle = createFigurePose();
dangle.head.pitch = 0.12;
for (const i of [0, 1] as const) {
  Object.assign(dangle.arms[i], { pitch: 1.4, roll: 1.05, elbow: 1.25, wrist: 0 });
  Object.assign(dangle.feet[i], {
    x: SIDES[i] * 0.1,
    y: ANKLE_HEIGHT,
    z: -0.05,
    pitch: -0.4,
    yaw: SIDES[i] * 0.1,
  });
}

/** Both knees bent over the feet, the chest ahead and the eyes up; the rest comes from the base. */
const crouch = createFigurePose();
Object.assign(crouch.pelvis, { z: -0.12, pitch: 0.2 });
crouch.spine.pitch = 0.12;
crouch.chest.pitch = 0.25;
crouch.head.pitch = -0.4;
for (const arm of crouch.arms) Object.assign(arm, { pitch: 0.75, roll: 0.45, elbow: 0.65 });

const copyPose = (from: FigurePose, out: FigurePose) => lerpPose(from, from, 0, out);
const FEET = [0, 1] as const;
const ground = createFigurePose();
const touch = createFigurePose();
const low = createFigurePose();
const mixed = createFigurePose();

/** Tips a place around the point between the feet, to the right with a positive angle. */
function tip(place: { x: number; y: number }, angle: number) {
  const { x, y } = place;
  place.x = x * Math.cos(angle) - y * Math.sin(angle);
  place.y = x * Math.sin(angle) + y * Math.cos(angle);
}

/**
 * The figure at a height above the ground with the lean of the parachute, positive to the right.
 * The body tips around the place between the feet, as the canopy does. `out` is not `base`.
 */
export function hangingPose(
  base: FigurePose,
  lean: number,
  height: number,
  out: FigurePose,
): FigurePose {
  const body = hangingBody(lean, height);
  copyPose(dangle, out);
  // Only the feet get ready for the ground below them.
  lerpPose(dangle, base, nearGround(height), ground);
  for (const i of FEET) {
    Object.assign(out.feet[i], ground.feet[i]);
    tip(out.feet[i], body.lean);
  }
  const { pelvis } = out;
  pelvis.y = base.pelvis.y - HANG_DROP;
  pelvis.z = base.pelvis.z - body.back;
  pelvis.roll = body.lean;
  tip(pelvis, body.lean);
  return out;
}

/** The figure `at` seconds after its feet touched the ground. `out` is not `base`. */
export function landingPose(base: FigurePose, at: number, out: FigurePose): FigurePose {
  copyPose(crouch, low);
  low.pelvis.x = base.pelvis.x;
  low.pelvis.y = base.pelvis.y - KNEE_BEND;
  // The feet stay where the walker has them, so they do not slide.
  for (const i of FEET) Object.assign(low.feet[i], base.feet[i]);
  if (at >= LANDING.rises) {
    const up = clamp01((at - LANDING.rises) / (LANDING.walks - LANDING.rises));
    return lerpPose(low, base, smooth(up), out);
  }
  hangingPose(base, 0, 0, touch);
  // The arms come down slower than the knees bend.
  lerpPose(touch, low, smooth(at / LANDING.rises), mixed);
  lerpPose(touch, low, brake(clamp01(at / LANDING.bent)), out);
  for (const i of FEET) Object.assign(out.arms[i], mixed.arms[i]);
  return out;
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
export function canopyAt(at: number): FallenCanopy {
  const down = clamp01(at / LANDING.walks);
  const off = 1 - (1 - down) ** 3;
  const left = 1 - clamp01((at - LANDING.folds) / (LANDING.gone - LANDING.folds));
  return {
    aside: LIES_ASIDE * off,
    back: AHEAD * (1 - off),
    drop: LIES_DROP * down,
    tall: (1 + (LIES_TALL - 1) * down) * left,
    wide: (1 + (LIES_WIDE - 1) * down) * left,
  };
}
