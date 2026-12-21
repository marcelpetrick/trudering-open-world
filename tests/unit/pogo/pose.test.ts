// SPDX-License-Identifier: GPL-3.0-or-later
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { applyPose } from "../../../src/character/ik";
import { createFigurePose } from "../../../src/character/pose";
import { ANKLE_HEIGHT, HIP_HALF_WIDTH, SHIN, THIGH, createRig } from "../../../src/character/rig";
import { GRIP, pogoPose } from "../../../src/pogo/pose";

const rig = createRig();
const wrist = new Vector3();

/** Knee flex in degrees from the hip-to-ankle distance of the left leg. */
function kneeFlex(spring: number): number {
  const pose = pogoPose(spring);
  const foot = pose.feet[0];
  const d = Math.hypot(foot.x - HIP_HALF_WIDTH, foot.y - pose.pelvis.y, foot.z - pose.pelvis.z);
  const cos = (THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN);
  return 180 - (Math.acos(cos) * 180) / Math.PI;
}

function wristGap(spring: number, side: 0 | 1): number {
  applyPose(rig, pogoPose(spring));
  rig.mesh.updateMatrixWorld(true);
  rig.arms[side].hand.getWorldPosition(wrist);
  return wrist.distanceTo(new Vector3(side === 0 ? GRIP.x : -GRIP.x, GRIP.y, GRIP.z));
}

describe("pogoPose", () => {
  it("stands both soles flat on the pegs on either side of the pole", () => {
    for (const spring of [0, 0.5, 1]) {
      const [left, right] = pogoPose(spring).feet;
      expect(left).toEqual({ x: 0.1, y: ANKLE_HEIGHT, z: -0.05, pitch: 0, yaw: 0.1, toe: 0 });
      expect(right).toEqual({ x: -0.1, y: ANKLE_HEIGHT, z: -0.05, pitch: 0, yaw: -0.1, toe: 0 });
    }
  });

  it("bends the knees about 55° at rest and about 80° when the spring is squashed", () => {
    expect(kneeFlex(0)).toBeCloseTo(55, 0);
    expect(kneeFlex(1)).toBeCloseTo(80, 0);
    expect(kneeFlex(0.5)).toBeGreaterThan(kneeFlex(0));
    expect(kneeFlex(0.5)).toBeLessThan(kneeFlex(1));
  });

  it("squashes the body down and forward on landing", () => {
    const rest = pogoPose(0);
    const squash = pogoPose(1);
    expect(rest.pelvis.y - squash.pelvis.y).toBeCloseTo(0.115, 3);
    expect(squash.pelvis.pitch).toBeGreaterThan(rest.pelvis.pitch);
    expect(squash.spine.pitch).toBeGreaterThan(rest.spine.pitch);
  });

  it("keeps the head level", () => {
    for (const spring of [0, 1]) {
      const pose = pogoPose(spring);
      expect(pose.head.pitch + pose.chest.pitch + pose.spine.pitch + pose.pelvis.pitch).toBeCloseTo(
        0,
        12,
      );
    }
  });

  it("holds the handle grips with both hands", () => {
    for (const side of [0, 1] as const) {
      expect(wristGap(0, side)).toBeLessThan(0.02);
      expect(wristGap(1, side)).toBeLessThan(0.02);
      expect(wristGap(0.5, side)).toBeLessThan(0.05);
    }
  });

  it("writes into the pose it is given", () => {
    const out = createFigurePose();
    expect(pogoPose(0.3, out)).toBe(out);
    expect(out).toEqual(pogoPose(0.3));
  });
});
