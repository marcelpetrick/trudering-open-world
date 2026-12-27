// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  createFigureGeometry,
  handAt,
  ELBOW_HEIGHT,
  LIMB,
  MOUTH,
  PART,
  SHOULDER_HEIGHT,
} from "../../../src/npc/look";

describe("NPC looks", () => {
  it("builds a figure with legs and arms that swing about the hips and shoulders", () => {
    const geometry = createFigureGeometry();
    const limbs = Array.from(geometry.getAttribute("limb").array);
    const parts = Array.from(geometry.getAttribute("part").array);
    const positions = Array.from(geometry.getAttribute("position").array);
    expect(new Set(limbs)).toEqual(new Set(Object.values(LIMB)));
    expect(new Set(parts)).toEqual(new Set(Object.values(PART)));
    const ys = positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(1.75, 6);
    // Left limbs are on +x (the figure faces +z, so its left is +x).
    limbs.forEach((limb, i) => {
      const x = positions[i * 3] ?? 0;
      if (limb === LIMB.leftLeg || limb === LIMB.leftArm) expect(x).toBeGreaterThan(0);
      if (limb === LIMB.rightLeg || limb === LIMB.rightArm) expect(x).toBeLessThan(0);
      if (limb === LIMB.rightForearm) expect(x).toBeLessThan(0);
    });
    expect(positions.length / 9).toBeLessThanOrEqual(120);
  });

  it("cuts only the right arm at the elbow, and it looks whole while it hangs (REQ-088)", () => {
    const geometry = createFigureGeometry();
    const limbs = Array.from(geometry.getAttribute("limb").array);
    const position = geometry.getAttribute("position");
    const reach = (limb: number) => {
      const ys = limbs.flatMap((one, i) => (one === limb ? [position.getY(i)] : []));
      return [Math.min(...ys), Math.max(...ys)].map((y) => Number(y.toFixed(3)));
    };
    expect(reach(LIMB.leftArm)).toEqual([0.78, 1.42]);
    expect(reach(LIMB.rightArm)).toEqual([ELBOW_HEIGHT, 1.42]);
    // It goes on above the elbow, so that a folded arm has no gap there.
    expect(reach(LIMB.rightForearm)).toEqual([0.78, 1.15]);
    // The shader takes both parts of the right arm by their numbers.
    expect([LIMB.rightArm, LIMB.rightForearm]).toEqual([4, 5]);
  });

  it("knows where the right hand is when the arm is raised and folded (REQ-088)", () => {
    const at = (raise: number, fold: number) =>
      handAt(raise, fold).map((value) => Number(value.toFixed(3)));
    expect(at(0, 0)).toEqual([-0.245, 0.78, 0]);
    // Straight ahead, and with the forearm up.
    expect(at(Math.PI / 2, 0)).toEqual([-0.245, SHOULDER_HEIGHT, 0.62]);
    const [x, y, z] = at(0, Math.PI / 2);
    expect([y, z]).toEqual([ELBOW_HEIGHT, 0.32]);
    expect(x).toBeCloseTo(-0.137, 3);
    // The hand of a smoker is beside the mouth, in front of the face.
    const hand = handAt(0.925, 2.47);
    expect(Math.hypot(...MOUTH.map((value, i) => value - (hand[i] ?? 0)))).toBeLessThan(0.11);
    expect(hand[2]).toBeGreaterThan(MOUTH[2] + 0.04);
  });
});
