// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { gaitPose, spawnGait } from "../../../src/character/gait";
import { lerpPose } from "../../../src/character/pose";

describe("lerpPose", () => {
  const a = gaitPose(spawnGait(), 0);
  const b = gaitPose({ ...spawnGait(), clock: 1, move: 1, phase: 0.3 }, 0);
  // JSON compares the numbers without telling -0 from 0.
  it("gives the first pose at 0 and the second at 1", () => {
    expect(JSON.stringify(lerpPose(a, b, 0))).toBe(JSON.stringify(a));
    expect(JSON.stringify(lerpPose(a, b, 1))).toBe(JSON.stringify(b));
  });
  it("blends every number halfway at 0.5", () => {
    const half = lerpPose(a, b, 0.5);
    expect(half.pelvis.y).toBeCloseTo((a.pelvis.y + b.pelvis.y) / 2, 12);
    expect(half.arms[1].elbow).toBeCloseTo((a.arms[1].elbow + b.arms[1].elbow) / 2, 12);
    expect(half.feet[0].z).toBeCloseTo((a.feet[0].z + b.feet[0].z) / 2, 12);
  });
  it("writes into a given pose and returns it, so a frame allocates nothing", () => {
    const out = gaitPose(spawnGait(), 0);
    const feet = out.feet;
    const half = lerpPose(a, b, 0.5, out);
    expect(half).toBe(out);
    expect(half.feet).toBe(feet);
    expect(JSON.stringify(half)).toBe(JSON.stringify(lerpPose(a, b, 0.5)));
    expect(JSON.stringify(lerpPose(a, b, 0.25))).not.toBe(JSON.stringify(half));
  });
});
