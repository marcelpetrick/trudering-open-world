// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-102: the figure in the air flaps its arms like a bird and kicks; on the pogo stick only the arms. */
import { createFigurePose, lerpPose, type FigurePose } from "../character/pose";

/** Beats of the arms and kicks of the legs, per second. */
const BEATS = 3.5;
const KICKS = 1.6;
const out = createFigurePose();

/** `base` is the pose on the ground or on the stick, `at` the seconds in the air. */
export function flapPose(
  base: FigurePose,
  at: number,
  share: number,
  onStick: boolean,
): FigurePose {
  lerpPose(base, base, 0, out);
  // Into the flight and out of it without a jump of the arms.
  const wild = Math.min(1, 12 * share, 12 * (1 - share));
  const beat = Math.sin(2 * Math.PI * BEATS * at);
  for (const arm of out.arms) {
    arm.pitch += (0.1 - arm.pitch) * wild;
    arm.roll += (1.45 + 0.75 * beat - arm.roll) * wild;
    arm.elbow += (0.25 - 0.2 * beat - arm.elbow) * wild;
  }
  out.head.pitch -= 0.25 * wild;
  if (onStick) return out;
  const kick = Math.sin(2 * Math.PI * KICKS * at) * wild;
  out.feet[0].z += 0.28 * kick;
  out.feet[1].z -= 0.28 * kick;
  for (const foot of out.feet) {
    foot.y += 0.12 * wild;
    foot.pitch -= 0.5 * wild;
  }
  return out;
}
