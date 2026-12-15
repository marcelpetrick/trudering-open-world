// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { CAR_SHAPES, PAINTS } from "../../../src/npc/carShapes";
import { Color } from "three";
import {
  createCarGeometry,
  createFigureGeometry,
  createWreckGeometry,
  LIMB,
  PART,
} from "../../../src/npc/look";

function values(geometry: ReturnType<typeof createCarGeometry>, name: string) {
  return Array.from(geometry.getAttribute(name).array);
}

describe("NPC looks", () => {
  it("builds four distinct car bodies in one geometry, each standing on the ground", () => {
    const geometry = createCarGeometry();
    const variants = values(geometry, "variant");
    const positions = values(geometry, "position");
    expect(new Set(variants)).toEqual(new Set([0, 1, 2, 3]));
    CAR_SHAPES.forEach((shape, variant) => {
      const ys: number[] = [];
      const zs: number[] = [];
      const xs: number[] = [];
      variants.forEach((v, i) => {
        if (v !== variant) return;
        xs.push(positions[i * 3] ?? 0);
        ys.push(positions[i * 3 + 1] ?? 0);
        zs.push(positions[i * 3 + 2] ?? 0);
      });
      expect(Math.min(...ys)).toBe(0);
      expect(Math.max(...ys)).toBeCloseTo(shape.height, 6);
      expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(shape.length, 6);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(shape.width, 6);
      // Triangles only, and few: low-poly.
      expect(ys.length % 3).toBe(0);
      expect(ys.length / 3).toBeLessThanOrEqual(120);
    });
    const paint = values(geometry, "paint");
    expect(new Set(paint)).toEqual(new Set([0, 1]));
    expect(geometry.getAttribute("normal").count).toBe(geometry.getAttribute("position").count);
    expect(PAINTS.length).toBeGreaterThanOrEqual(8);
  });

  it("sets the tyres 2 cm inside the body sides, so that no face fights with a side", () => {
    const tyre = Math.fround(0.012);
    for (const [geometry, width] of [
      [createCarGeometry(), Math.max(...CAR_SHAPES.map((shape) => shape.width))],
      [createWreckGeometry(2, 0xffffff).geometry, CAR_SHAPES[2]?.width ?? 0],
    ] as const) {
      const colours = values(geometry, "color");
      const positions = values(geometry, "position");
      const xs = positions.filter((_, i) => i % 3 === 0 && colours[i] === tyre);
      expect(xs.length).toBeGreaterThan(0);
      expect(Math.max(...xs.map(Math.abs))).toBeCloseTo(width / 2 - 0.02, 6);
    }
  });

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

  it("builds a single painted car with four hazard lamps for a wreck", () => {
    const shared = createCarGeometry();
    const coarse = values(shared, "variant").filter((v) => v === 1).length;
    const { geometry, hazard } = createWreckGeometry(1, 0xa3302b);
    // The body is cut into cells of at most 0.2 m so that it can dent; four lamp blocks of
    // six quads (two triangles each) follow it.
    expect(hazard.count).toBe(4 * 36);
    expect(hazard.start).toBeGreaterThan(10 * coarse);
    expect(geometry.getAttribute("position").count).toBe(hazard.start + 4 * 36);
    expect(geometry.getAttribute("normal").count).toBe(hazard.start + 4 * 36);
    const body = values(geometry, "position").slice(0, hazard.start * 3);
    for (let t = 0; t < body.length; t += 9) {
      const side = (i: number, j: number) =>
        Math.hypot(
          (body[t + i] ?? 0) - (body[t + j] ?? 0),
          (body[t + i + 1] ?? 0) - (body[t + j + 1] ?? 0),
          (body[t + i + 2] ?? 0) - (body[t + j + 2] ?? 0),
        );
      expect(Math.min(side(0, 3), side(3, 6), side(0, 6))).toBeLessThanOrEqual(0.2 + 1e-6);
    }
    expect(geometry.getAttribute("variant")).toBeUndefined();
    expect(geometry.getAttribute("paint")).toBeUndefined();
    // The first quad is a painted side of the lower body.
    const paint = new Color(0xa3302b);
    const colours = values(geometry, "color");
    expect(colours.slice(0, 3)).toEqual([paint.r, paint.g, paint.b].map(Math.fround));
    // The lamps sit at the four corners, 1 cm proud of the sides and flush with the ends.
    const shape = CAR_SHAPES[1];
    const positions = values(geometry, "position").slice(hazard.start * 3);
    const xs = positions.filter((_, i) => i % 3 === 0);
    const zs = positions.filter((_, i) => i % 3 === 2);
    expect(Math.max(...xs)).toBeCloseTo((shape?.width ?? 0) / 2 + 0.01, 6);
    expect(Math.min(...xs)).toBeCloseTo(-(shape?.width ?? 0) / 2 - 0.01, 6);
    expect(Math.max(...zs)).toBeCloseTo((shape?.length ?? 0) / 2, 6);
    expect(Math.min(...zs)).toBeCloseTo(-(shape?.length ?? 0) / 2, 6);
    expect(geometry.boundingSphere?.radius).toBeGreaterThan(2);
  });
});
