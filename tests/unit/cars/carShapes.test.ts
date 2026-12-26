// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: the body types of the traffic and parked cars, how often each one comes, and its paint.
import { describe, expect, it } from "vitest";
import {
  CAR_MIX,
  CAR_SHAPES,
  PAINTS,
  POLICE_VARIANT,
  heightOf,
  paintOf,
  variantOf,
} from "../../../src/cars/carShapes";

const share = (paints: readonly number[]) =>
  PAINTS.filter((paint) => paints.includes(paint)).length / PAINTS.length;

describe("REQ-077 body types", () => {
  it("has eight types and the police car, and the first four keep their outline and mass", () => {
    expect(CAR_SHAPES.map(({ name }) => name)).toEqual([
      ...["hatchback", "saloon", "estate", "van"],
      ...["small car", "SUV", "delivery van", "taxi", "police car"],
    ]);
    const old = CAR_SHAPES.slice(0, 4).map((s) => [s.length, s.width, s.height, s.mass]);
    expect(old).toEqual([
      [3.9, 1.72, 1.46, 1200],
      [4.5, 1.78, 1.42, 1500],
      [4.6, 1.8, 1.5, 1550],
      [4.9, 1.9, 1.98, 1950],
    ]);
  });

  it("has no type that is too big for a parking place of 4.94 m by 1.94 m (REQ-018)", () => {
    expect(Math.max(...CAR_SHAPES.map(({ length }) => length))).toBe(4.9);
    expect(Math.max(...CAR_SHAPES.map(({ width }) => width))).toBe(1.9);
  });

  it("gives the common types more often than the van, the delivery van and the taxi", () => {
    const count = (variant: number) => CAR_MIX.filter((v) => v === variant).length;
    // The police comes only in a chase.
    expect(CAR_SHAPES[POLICE_VARIANT]?.name).toBe("police car");
    expect(CAR_SHAPES.map((_, variant) => count(variant))).toEqual([5, 3, 4, 2, 3, 5, 1, 1, 0]);
    expect([0, 1, CAR_MIX.length, CAR_MIX.length + 1].map(variantOf)).toEqual([0, 1, 0, 1]);
  });

  it("paints most cars grey, black or white, as on German streets, and the taxi cream", () => {
    expect(share([0xb4b9be, 0x7b8188, 0x4b5056, 0x33373c])).toBeCloseTo(0.32, 9);
    expect(share([0x121316])).toBeCloseTo(0.24, 9);
    expect(share([0xeff0ee])).toBeCloseTo(0.2, 9);
    expect(share([0x1f3f73, 0x2f6aa8])).toBeCloseTo(0.12, 9);
    expect(share([0x9d1c20])).toBeCloseTo(0.08, 9);
    expect(paintOf(0, 3)).toBe(PAINTS[3]);
    expect(paintOf(0, PAINTS.length + 3)).toBe(PAINTS[3]);
    expect(paintOf(7, 3)).toBe(0xe6d9b0);
  });

  it("tells how high each type is, and takes the first one for an unknown type", () => {
    expect([4, 6, 99].map(heightOf)).toEqual([1.48, 2.25, 1.46]);
  });
});
