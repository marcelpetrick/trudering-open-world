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
    const { geometry, hazard, pieces } = createWreckGeometry(1, 0xa3302b);
    // The body is cut into cells of at most 0.2 m so that it can dent; four lamp blocks of
    // six quads (two triangles each) follow it.
    expect(hazard.count).toBe(4 * 36);
    expect(hazard.start).toBeGreaterThan(10 * coarse);
    // Two bumpers and the holes behind them follow the lamps (REQ-068), in cells of 0.2 m too.
    const count = geometry.getAttribute("position").count;
    expect(count - hazard.start - hazard.count).toBe(pieces.length - hazard.start - hazard.count);
    expect(count).toBeGreaterThan(hazard.start + 4 * 36);
    expect(geometry.getAttribute("normal").count).toBe(count);
    const counts = [0, 1, 2, 3, 4, 5, 6].map((k) => pieces.filter((piece) => piece === k).length);
    // Four lamps of the same size, and two bumpers of the same size.
    expect(counts.slice(1, 5)).toEqual(Array(4).fill(counts[1]));
    expect(counts[5]).toBe(counts[6]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(count);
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
    // The first quads close the dark floor (REQ-039); the painted top of the lower body follows.
    const paint = new Color(0xa3302b);
    const colours = values(geometry, "color");
    expect(colours.slice(0, 3)).toEqual([0.03, 0.03, 0.03].map(Math.fround));
    const floor = 9 * 23 * 6;
    expect(colours.slice(floor * 3, floor * 3 + 3)).toEqual(
      [paint.r, paint.g, paint.b].map(Math.fround),
    );
    // The lamps sit at the four corners, 1 cm proud of the sides and flush with the ends.
    const shape = CAR_SHAPES[1];
    const positions = values(geometry, "position").slice(
      hazard.start * 3,
      (hazard.start + hazard.count) * 3,
    );
    const xs = positions.filter((_, i) => i % 3 === 0);
    const zs = positions.filter((_, i) => i % 3 === 2);
    expect(Math.max(...xs)).toBeCloseTo((shape?.width ?? 0) / 2 + 0.01, 6);
    expect(Math.min(...xs)).toBeCloseTo(-(shape?.width ?? 0) / 2 - 0.01, 6);
    expect(Math.max(...zs)).toBeCloseTo((shape?.length ?? 0) / 2, 6);
    expect(Math.min(...zs)).toBeCloseTo(-(shape?.length ?? 0) / 2, 6);
    expect(geometry.boundingSphere?.radius).toBeGreaterThan(2);
  });
});

describe("REQ-039 underbody", () => {
  /** Vertices of faces that look down at the ride height (the floor of the lower body). */
  function floor(geometry: ReturnType<typeof createCarGeometry>) {
    const positions = values(geometry, "position");
    const normals = values(geometry, "normal");
    const colours = values(geometry, "color");
    const found: number[][] = [];
    for (let i = 0; i < positions.length / 3; i++) {
      if (Math.abs((positions[i * 3 + 1] ?? 0) - 0.26) < 1e-6 && normals[i * 3 + 1] === -1) {
        found.push(colours.slice(i * 3, i * 3 + 3));
      }
    }
    return found;
  }
  it("closes the floor of a wreck with a dark underbody, which shows when it rolls over", () => {
    const shape = CAR_SHAPES[1];
    if (!shape) throw new Error("no shape");
    const under = floor(createWreckGeometry(1, 0xffffff).geometry);
    // The floor is cut into 0.2 m cells like the rest of the body: two triangles each.
    const cells = Math.ceil(shape.width / 0.2) * Math.ceil((shape.length - 0.02) / 0.2);
    expect(under).toHaveLength(cells * 6);
    expect(under.every((colour) => colour.every((c) => Math.abs(c - 0.03) < 1e-6))).toBe(true);
  });
  it("leaves the floor of the traffic cars open: nobody sees it on the road", () => {
    expect(floor(createCarGeometry())).toEqual([]);
  });
});
