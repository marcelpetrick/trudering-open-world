// SPDX-License-Identifier: GPL-3.0-or-later
import { createFigurePose, lerpPose, type FigurePose } from "../character/pose";

const kneel = createFigurePose();
kneel.pelvis.y = 0.49;
kneel.pelvis.z = -0.02;
kneel.spine.pitch = 0.29;
kneel.head.pitch = 0.23;
kneel.arms[0] = { pitch: 0.89, roll: 0.31, elbow: 0.28 };
kneel.arms[1] = { pitch: 0.89, roll: 0.31, elbow: 0.28 };
kneel.feet[0] = { x: 0.14, y: 0.095, z: -0.41, pitch: -0.7, yaw: 0.04 };
kneel.feet[1] = { x: -0.14, y: 0.095, z: -0.41, pitch: -0.7, yaw: -0.04 };

const seated = createFigurePose();
seated.pelvis.y = 0.24;
seated.spine.pitch = 0.13;
seated.head.pitch = 0.16;
seated.arms[0] = { pitch: 0.52, roll: 0.16, elbow: 0.57 };
seated.arms[1] = { pitch: 0.49, roll: 0.18, elbow: 0.56 };
seated.feet[0] = { x: -0.08, y: 0.09, z: 0.23, pitch: 0.08, yaw: -0.88 };
seated.feet[1] = { x: 0.08, y: 0.084, z: 0.21, pitch: 0.08, yaw: 0.88 };

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Writes the pose and returns the amount by which to open the two knees. */
export function picnicPose(idle: FigurePose, posture: number, pour: number, out: FigurePose) {
  if (posture <= 0.42) {
    lerpPose(idle, kneel, smooth(posture / 0.42), out);
    return 0;
  }
  const sit = smooth((posture - 0.42) / 0.58);
  lerpPose(kneel, seated, sit, out);
  const reach = Math.min(pour / 0.9, 1);
  const tip = Math.max((pour - 0.9) * 10, 0);
  out.arms[0].pitch += 0.57 * reach - 0.16 * tip;
  out.arms[0].roll -= 0.1 * reach + 0.03 * tip;
  out.arms[0].elbow += -0.47 * reach + 0.384 * tip;
  out.arms[1].pitch += 0.28 * pour;
  out.arms[1].elbow += 0.25 * pour;
  out.chest.yaw -= 0.16 * pour;
  out.head.pitch += 0.19 * pour;
  return sit;
}
