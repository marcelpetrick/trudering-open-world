// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createFigureGeometry, LIMB, PART } from "../../../src/npc/look";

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
    });
    expect(positions.length / 9).toBeLessThanOrEqual(120);
  });
});
