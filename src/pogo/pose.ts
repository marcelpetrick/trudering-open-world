// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The figure on the pogo stick (REQ-047), in the figure frame: the pole stands at x = z = 0,
 * the soles on the pegs at y = 0, facing +z. The knees stay bent; on landing the spring
 * squashes and the figure sinks deeper into the knees, its hands still on the grips.
 */
import { ANKLE_HEIGHT, SIDES } from "../character/dimensions";
import { createFigurePose, type FigurePose } from "../character/pose";

/** Left wrist on the handle (the right one mirrors x), in the figure frame. */
export const GRIP = { x: 0.2, y: 0.85, z: 0.02 } as const;

/** Body at rest (spring 0) and squashed (spring 1); knee flex 55° and 80°. */
const REST = {
  pelvisY: 0.8317,
  pelvisZ: -0.18,
  pelvisPitch: 0.12,
  spinePitch: 0.06,
  armPitch: -0.02,
  armRoll: 0.04,
  elbow: 1.08,
};
const SQUASH: typeof REST = {
  pelvisY: 0.7165,
  pelvisZ: -0.22,
  pelvisPitch: 0.24,
  spinePitch: 0.1,
  armPitch: -0.18,
  armRoll: 0.04,
  elbow: 1.84,
};
const CHEST_PITCH = 0.05;
/** The ankles stand behind the pole, a hip width apart, toes turned out a little. */
const FOOT = { x: 0.1, z: -0.05, yaw: 0.1 };

/** Writes the pose for a spring compression from 0 to 1 into out (a new pose by default). */
export function pogoPose(spring: number, out: FigurePose = createFigurePose()): FigurePose {
  const mix = (key: keyof typeof REST) => REST[key] + (SQUASH[key] - REST[key]) * spring;
  const pitch = mix("pelvisPitch");
  const spine = mix("spinePitch");
  Object.assign(out.pelvis, { x: 0, y: mix("pelvisY"), z: mix("pelvisZ"), pitch, yaw: 0, roll: 0 });
  Object.assign(out.spine, { pitch: spine, yaw: 0, roll: 0 });
  Object.assign(out.chest, { pitch: CHEST_PITCH, yaw: 0, roll: 0 });
  Object.assign(out.head, { pitch: -(pitch + spine + CHEST_PITCH), yaw: 0, roll: 0 });
  for (const arm of out.arms) {
    Object.assign(arm, {
      pitch: mix("armPitch"),
      roll: mix("armRoll"),
      elbow: mix("elbow"),
      wrist: 0,
    });
  }
  for (const index of [0, 1] as const) {
    const side = SIDES[index];
    Object.assign(out.feet[index], {
      x: side * FOOT.x,
      y: ANKLE_HEIGHT,
      z: FOOT.z,
      pitch: 0,
      yaw: side * FOOT.yaw,
      toe: 0,
    });
  }
  return out;
}
