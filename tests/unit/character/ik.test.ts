// SPDX-License-Identifier: GPL-3.0-or-later
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { MAX_REACH, applyPose, footTurn, solveLeg } from "../../../src/character/ik";
import { createFigurePose } from "../../../src/character/pose";
import { SHIN, THIGH, createRig } from "../../../src/character/rig";

const down = new Vector3(0, -1, 0);
const forward = new Vector3(0, 0, 1);

function joints(hip: Vector3, ankle: Vector3) {
  const leg = solveLeg(hip, ankle, forward);
  const knee = hip.clone().add(down.clone().applyQuaternion(leg.thigh).multiplyScalar(THIGH));
  const foot = knee.clone().add(down.clone().applyQuaternion(leg.shin).multiplyScalar(SHIN));
  return { leg, knee, foot };
}

describe("solveLeg", () => {
  it("reaches a target within range and bends the knee forward", () => {
    const hip = new Vector3(0.1, 0.9, 0);
    const target = new Vector3(0.1, 0.15, 0.2);
    const { leg, knee, foot } = joints(hip, target);
    expect(leg.reached).toBe(true);
    expect(foot.distanceTo(target)).toBeLessThan(1e-9);
    expect(knee.z).toBeGreaterThan(0.2);
    expect(knee.x).toBeCloseTo(0.1, 9);
  });
  it("keeps the knee axis level, so the shin turns only about the knee", () => {
    const { leg } = joints(new Vector3(0, 0.9, 0), new Vector3(0, 0.2, -0.1));
    const relative = leg.thigh.clone().invert().multiply(leg.shin);
    const axis = new Vector3(relative.x, relative.y, relative.z).normalize();
    expect(Math.abs(axis.x)).toBeCloseTo(1, 9);
  });
  it("stretches towards a target out of reach and says so", () => {
    const hip = new Vector3(0, 0.9, 0);
    const { leg, foot } = joints(hip, new Vector3(0, -0.5, 0));
    expect(leg.reached).toBe(false);
    expect(foot.distanceTo(hip)).toBeCloseTo(MAX_REACH, 9);
    expect(foot.x).toBeCloseTo(0, 9);
    expect(foot.z).toBeCloseTo(0, 6);
  });
  it("points the leg straight down for an ankle exactly at the hip, with no NaN", () => {
    const hip = new Vector3(0, 0.9, 0);
    const { leg, foot } = joints(hip, hip.clone());
    for (const q of [leg.thigh, leg.shin]) {
      expect([q.x, q.y, q.z, q.w].every(Number.isFinite)).toBe(true);
    }
    expect(foot.x).toBeCloseTo(0, 9);
    expect(foot.z).toBeCloseTo(0, 9);
    expect(foot.distanceTo(hip)).toBeLessThan(1e-5);
  });
  it("points down below 1 µm and preserves direction at and above 1 µm", () => {
    const hip = new Vector3();
    for (const [offset, x, y] of [
      [0.5e-6, 0, -1e-6],
      [1e-6, 1e-6, 0],
      [2e-6, 2e-6, 0],
    ] as const) {
      const { leg, foot } = joints(hip, new Vector3(offset, 0, 0));
      expect(leg.thigh.length()).toBeCloseTo(1, 12);
      expect(leg.shin.length()).toBeCloseTo(1, 12);
      expect(foot.x).toBeCloseTo(x, 12);
      expect(foot.y).toBeCloseTo(y, 12);
      expect(foot.z).toBeCloseTo(0, 12);
    }
  });
  it("writes into a given solution and returns it", () => {
    const out = { thigh: new Quaternion(), shin: new Quaternion(), reached: false };
    const leg = solveLeg(new Vector3(0, 0.9, 0), new Vector3(0, 0.2, 0.1), forward, out);
    expect(leg).toBe(out);
    expect(out.reached).toBe(true);
    expect(out.thigh.equals(new Quaternion())).toBe(false);
  });
  it("folds no further than the shorter bone allows for a target at the hip", () => {
    const hip = new Vector3(0, 0.9, 0);
    const { foot } = joints(hip, new Vector3(0, 0.9 - 1e-9, 0));
    expect(foot.distanceTo(hip)).toBeLessThan(1e-5);
  });
});

describe("footTurn", () => {
  it("turns the toe up for a positive pitch and left for a positive yaw", () => {
    const toe = forward.clone().applyQuaternion(footTurn(0.3, 0));
    expect(toe.y).toBeCloseTo(Math.sin(0.3), 12);
    const left = forward.clone().applyQuaternion(footTurn(0, 0.3));
    expect(left.x).toBeCloseTo(Math.sin(0.3), 12);
    expect(footTurn(0, 0).equals(new Quaternion())).toBe(true);
  });
});

it("keeps the rest angle for an omitted wrist and applies an explicit turn", () => {
  const rig = createRig();
  const pose = createFigurePose();
  delete pose.arms[0].wrist;
  pose.arms[1].wrist = 0.125;
  applyPose(rig, pose);
  expect(rig.arms[0].hand.rotation.z).toBe(-0.12);
  expect(rig.arms[1].hand.rotation.z).toBe(0.245);
});
