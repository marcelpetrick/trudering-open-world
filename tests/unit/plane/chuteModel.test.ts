// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3 } from "three";
import { describe, expect, it } from "vitest";
import { createChuteModel } from "../../../src/plane/chuteModel";

describe("the parachute model (REQ-071)", () => {
  it("is a canopy over the head with lines down to the shoulders, in two draw calls", () => {
    const { group, canopy, lines } = createChuteModel();
    expect(group.children).toEqual([canopy, lines]);
    const top = new Box3().setFromObject(canopy);
    expect(top.min.y).toBeGreaterThan(2.2);
    expect(top.max.y).toBeLessThan(3.6);
    expect(top.max.x - top.min.x).toBeCloseTo(2.6, 1);
    const hang = new Box3().setFromObject(lines);
    expect(hang.min.y).toBeCloseTo(1.4, 6);
    expect(hang.max.y).toBeCloseTo(top.min.y, 1);
    expect(canopy.geometry.getAttribute("color").count).toBe(
      canopy.geometry.getAttribute("position").count,
    );
  });
});
