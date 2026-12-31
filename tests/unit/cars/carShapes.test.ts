// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: the body types of the traffic and parked cars, how often each one comes, and its paint.
import { describe, expect, it } from "vitest";
import {
  BOX_VAN,
  CAR_MIX,
  CAR_SHAPES,
  HIGH_VAN,
  PAINTS,
  POLICE_VARIANT,
  RED_CAR,
  TINY_CAR,
  heightOf,
  isMenuType,
  paintOf,
  variantOf,
} from "../../../src/cars/carShapes";

const share = (paints: readonly number[]) =>
  PAINTS.filter((paint) => paints.includes(paint)).length / PAINTS.length;

describe("REQ-077 body types", () => {
  it("has eleven types and the police car, and the first four keep their outline and mass", () => {
    expect(CAR_SHAPES.map(({ name }) => name)).toEqual([
      ...["hatchback", "saloon", "estate", "van"],
      ...["small car", "SUV", "delivery van", "taxi", "police car"],
      ...["high-roof van", "box van", "tiny car"],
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
    const parked = CAR_SHAPES.filter((_, variant) => CAR_MIX.includes(variant));
    expect(Math.max(...parked.map(({ length }) => length))).toBe(4.9);
    expect(Math.max(...parked.map(({ width }) => width))).toBe(1.9);
  });

  it("has two larger vans, which come later to the traffic and stand on no place (REQ-103)", () => {
    const sizes = [HIGH_VAN, BOX_VAN].map((variant) => {
      const { length, width, height, mass } = CAR_SHAPES[variant] as (typeof CAR_SHAPES)[0];
      return [length, width, height, mass];
    });
    expect(sizes).toEqual([
      [5.9, 1.98, 2.6, 2600],
      [6.5, 2.1, 2.95, 3200],
    ]);
    expect([HIGH_VAN, BOX_VAN].some((variant) => CAR_MIX.includes(variant))).toBe(false);
    expect([HIGH_VAN, BOX_VAN, RED_CAR].map(isMenuType)).toEqual([false, false, true]);
  });

  it("has a tiny car, much shorter and lighter than all others, and higher than the small car (REQ-026)", () => {
    expect(TINY_CAR).toBe(11);
    const tiny = CAR_SHAPES[TINY_CAR] as (typeof CAR_SHAPES)[0];
    expect([tiny.length, tiny.width, tiny.height, tiny.mass]).toEqual([2.7, 1.65, 1.55, 900]);
    const small = CAR_SHAPES[4] as (typeof CAR_SHAPES)[0];
    for (const other of CAR_SHAPES.filter((shape) => shape !== tiny)) {
      expect(other.length).toBeGreaterThan(tiny.length + 0.8);
      expect(other.mass).toBeGreaterThan(tiny.mass);
    }
    expect(tiny.height).toBeGreaterThan(small.height);
    // It is of the usual mould, and no vehicle of the menu.
    expect([TINY_CAR, TINY_CAR + 1].map(isMenuType)).toEqual([false, true]);
  });

  it("paints the tiny car in seven turns, and leaves the paints of the others (REQ-103)", () => {
    const paints = Array.from({ length: 14 }, (_, i) => paintOf(TINY_CAR, i));
    expect(paints.slice(0, 7)).toEqual([
      ...[0xeff0ee, 0xb8142c, 0xb4b9be, 0x1746c8, 0xf2c014, 0xeff0ee, 0x2f7d46],
    ]);
    expect(paints.slice(7)).toEqual(paints.slice(0, 7));
    expect(paintOf(RED_CAR, 1)).toBe(0xb8142c);
    expect(paintOf(RED_CAR + 1, 1)).toBe(0xf2c014);
    expect(paintOf(RED_CAR + 2, 4)).toBe(0xf0f0ea);
  });

  it("gives mostly hatchbacks, estates and saloons, one tiny car in eight and few vans (REQ-026)", () => {
    const count = (variant: number) => CAR_MIX.filter((v) => v === variant).length;
    expect(CAR_MIX).toHaveLength(48);
    // The police comes only in a chase.
    expect(CAR_SHAPES[POLICE_VARIANT]?.name).toBe("police car");
    expect(CAR_SHAPES.map((_, variant) => count(variant))).toEqual([
      ...[11, 7, 9, 2, 4, 6, 1, 2, 0, 0, 0, 6],
    ]);
    expect([0, 1, CAR_MIX.length, CAR_MIX.length + 1].map(variantOf)).toEqual([0, 1, 0, 1]);
    // Two tiny cars never stand side by side: at least four others come between them.
    const places = [...CAR_MIX, ...CAR_MIX].flatMap((v, i) => (v === TINY_CAR ? [i] : []));
    const gaps = places.slice(1).map((place, i) => place - (places[i] as number));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(5);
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

  it("paints most of the larger vans white (REQ-103)", () => {
    const white = [HIGH_VAN, BOX_VAN].map(
      (variant) => [0, 1, 2, 3, 4, 5].filter((i) => paintOf(variant, i) === 0xeff0ee).length,
    );
    expect(white).toEqual([4, 3]);
    expect(paintOf(HIGH_VAN, 6)).toBe(paintOf(HIGH_VAN, 0));
  });

  it("tells how high each type is, and takes the first one for an unknown type", () => {
    expect([4, 6, 99].map(heightOf)).toEqual([1.48, 2.25, 1.46]);
  });
});
