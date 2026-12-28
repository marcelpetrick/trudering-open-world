// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3 } from "three";
import { describe, expect, it } from "vitest";
import { createChuteModel } from "../../../src/plane/chuteModel";
import { LANDING, LIES_RADIUS } from "../../../src/plane/canopy";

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

  const boxOf = (model: ReturnType<typeof createChuteModel>) => {
    model.group.updateMatrixWorld(true);
    return {
      canopy: new Box3().setFromObject(model.canopy, true),
      lines: new Box3().setFromObject(model.lines, true),
    };
  };

  it("leans with the figure and stays over its shoulders (CR-15)", () => {
    const model = createChuteModel();
    const middle = () => boxOf(model).canopy.getCenter(model.group.position.clone());
    model.hang(0.2, 20);
    // The right side is -x.
    expect(middle().x).toBeLessThan(-0.4);
    model.hang(-0.2, 20);
    expect(middle().x).toBeGreaterThan(0.4);
    expect(middle().z).toBeCloseTo(0, 6);
    model.hang(-0.2, 0);
    expect(middle().x).toBeCloseTo(0, 6);
    expect(middle().z).toBeCloseTo(-0.15, 6);
  });

  it("goes on from there when the feet touch, and lies on the ground after 0.9 s", () => {
    const model = createChuteModel();
    model.hang(0, 0);
    const before = boxOf(model);
    model.fall(0);
    const after = boxOf(model);
    for (const part of ["canopy", "lines"] as const) {
      expect(after[part].min.distanceTo(before[part].min)).toBeCloseTo(0, 6);
      expect(after[part].max.distanceTo(before[part].max)).toBeCloseTo(0, 6);
    }
    let last = after.canopy.min.y;
    for (let at = 1 / 60; at <= LANDING.walks; at += 1 / 60) {
      model.fall(at);
      const { canopy, lines } = boxOf(model);
      expect(canopy.min.y).toBeLessThan(last);
      expect(lines.max.y).toBeCloseTo(canopy.min.y, 6);
      last = canopy.min.y;
    }
    model.fall(LANDING.walks);
    const { canopy, lines } = boxOf(model);
    expect(canopy.min.y).toBeCloseTo(0.02, 6);
    expect(canopy.max.y).toBeLessThan(0.15);
    expect(canopy.max.x - canopy.min.x).toBeCloseTo(1.25 * 2.6, 1);
    // To the left of the figure.
    expect((canopy.max.x + canopy.min.x) / 2).toBeCloseTo(2.1, 6);
    expect((canopy.max.z + canopy.min.z) / 2).toBeCloseTo(0, 6);
    expect(lines.min.y).toBeGreaterThan(0);
  });

  it.each([1, -1] as const)("lies on a slope to the side %d, too", (side) => {
    const model = createChuteModel();
    model.fall(0, { side, size: 1, rise: 0.42 });
    expect(model.canopy.position.y).toBeCloseTo(0, 6);
    model.fall(LANDING.walks, { side, size: 1, rise: 0.42 });
    model.group.updateMatrixWorld(true);
    // The ground is 0.42 m higher 2.1 m beside the figure. The cloth lies on it at both ends.
    const at = model.canopy.geometry.getAttribute("position");
    const point = model.group.position.clone();
    let [west, east] = [0, 0];
    for (let i = 0; i < at.count; i++) {
      model.canopy.localToWorld(point.fromBufferAttribute(at, i));
      const above = point.y - 0.2 * side * point.x;
      expect(above).toBeGreaterThan(-0.05);
      expect(above).toBeLessThan(0.15);
      west = Math.min(west, point.x);
      east = Math.max(east, point.x);
    }
    expect(Math.max(east, -west)).toBeGreaterThan(3.5);
    expect(Math.sign(east + west)).toBe(side);
  });

  it("lies small beside the figure where a wall is near", () => {
    const model = createChuteModel();
    const size = 0.45;
    model.fall(0, { side: 1, size, rise: 0 });
    // It begins as the open canopy over the head.
    expect(boxOf(model).canopy.max.x).toBeCloseTo(1.3, 1);
    model.fall(LANDING.walks, { side: 1, size, rise: 0 });
    const { canopy } = boxOf(model);
    expect((canopy.max.x + canopy.min.x) / 2).toBeCloseTo(size * 2.1, 6);
    expect((canopy.max.x - canopy.min.x) / 2).toBeCloseTo(size * LIES_RADIUS, 2);
    // On a slope of 0.42 m over the whole 2.1 m it still lies on the ground.
    model.fall(LANDING.walks, { side: 1, size, rise: size * 0.42 });
    expect(model.canopy.rotation.z).toBeCloseTo(Math.atan2(0.42, 2.1), 9);
  });

  it("is gone after 2.9 s, and whole again for the next flight", () => {
    const model = createChuteModel();
    const whole = boxOf(model).canopy;
    model.fall(LANDING.gone - 0.01, { side: -1, size: 1, rise: 0.3 });
    expect(model.group.visible).toBe(true);
    model.fall(LANDING.gone);
    expect(model.group.visible).toBe(false);
    model.hang(0, 20);
    expect(model.group.visible).toBe(true);
    expect(boxOf(model).canopy).toEqual(whole);
  });
});
