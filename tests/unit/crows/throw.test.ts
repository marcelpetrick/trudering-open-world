// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createFigurePose } from "../../../src/character/pose";
import { openHand, THROW, throwPose } from "../../../src/crows/throw";

function gait() {
  const pose = createFigurePose();
  Object.assign(pose.arms[0], { pitch: 0.3, elbow: 0.2 });
  Object.assign(pose.arms[1], { pitch: -0.3, roll: 0.1, elbow: 0.4 });
  pose.chest.yaw = 0.05;
  pose.pelvis.y = 0.9;
  return pose;
}
const at = (seconds: number) => throwPose(gait(), seconds, createFigurePose());

describe("the throw of the peanuts (REQ-070)", () => {
  it("begins and ends in the pose of the gait and leaves that pose as it is", () => {
    const base = gait();
    for (const seconds of [0, THROW.time, THROW.time + 1, -0.1]) {
      expect(throwPose(base, seconds, createFigurePose())).toEqual(gait());
    }
    expect(base).toEqual(gait());
    // An arm without a wrist has a straight one.
    delete base.arms[1].wrist;
    expect(throwPose(base, 0.1, createFigurePose()).arms[1].wrist).toBeCloseTo(0.1, 9);
  });

  it("swings the right arm back and then up to the front, and only that arm", () => {
    const [back, open, after] = [at(0.42), at(THROW.opens), at(0.78)];
    expect(back.arms[1].pitch).toBeCloseTo(-0.75, 9);
    expect(open.arms[1].pitch).toBeCloseTo(1.15, 9);
    expect(after.arms[1].pitch).toBeGreaterThan(open.arms[1].pitch);
    for (const pose of [back, open, after]) {
      expect(pose.arms[0]).toEqual(gait().arms[0]);
      expect(pose.pelvis).toEqual(gait().pelvis);
      // The chest turns with the arm, the head does not.
      expect(pose.chest.yaw + pose.head.yaw).toBeCloseTo(0.05, 9);
    }
    expect(back.chest.yaw).toBeLessThan(0);
    expect(open.chest.yaw).toBeGreaterThan(0.2);
  });

  it("never jumps", () => {
    let last = at(0).arms[1].pitch;
    for (let t = 1 / 60; t < THROW.time + 0.1; t += 1 / 60) {
      const { pitch } = at(t).arms[1];
      expect(Math.abs(pitch - last), `at ${t} s`).toBeLessThan(0.25);
      last = pitch;
    }
  });

  it("opens the hand in front of the figure on its right side", () => {
    expect(openHand({ x: 10, y: 100, z: 20, heading: 0 })).toEqual({
      ...{ x: 9.8, y: 101.15, z: 20.5, heading: 0 },
    });
    const east = openHand({ x: 0, y: 0, z: 0, heading: Math.PI / 2 });
    expect(east.x).toBeCloseTo(0.5, 9);
    // To the right of somebody who looks east (+x) is south (+z).
    expect(east.z).toBeCloseTo(0.2, 9);
  });
});
