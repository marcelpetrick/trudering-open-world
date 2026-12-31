// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-078: the horn of each type of car, its strokes, and how the player hears it.
import { afterEach, describe, expect, it } from "vitest";
import { ownHornOf, type DiscHorn } from "../../../src/audio/ownHorn";
import { hearHorn, hornOf, strokesOf, type HornEar, type HornPlace } from "../../../src/audio/horn";
import {
  BOX_VAN,
  BUGGY,
  BUS,
  CAR_MIX,
  CAR_SHAPES,
  HIGH_VAN,
  RED_CAR,
  TINY_CAR,
} from "../../../src/cars/carShapes";
import { DAY, light } from "../../../src/look/light";

afterEach(() => {
  light.set(DAY);
});

const indexOf = (name: string) => CAR_SHAPES.findIndex((shape) => shape.name === name);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
/** The camera looks north (towards -z): right is +x. */
const ear: HornEar = { x: 0, z: 0, height: 0, rightX: 1, rightZ: 0, vx: 0, vz: 0 };
const at = (x: number, z: number, change: Partial<HornPlace> = {}): HornPlace => ({
  ...{ x, z, vx: 0, vz: 0 },
  ...change,
});

describe("REQ-078 the horn of a type", () => {
  it("is high and thin on a small car, low and full on a van and an SUV", () => {
    const tone = (name: string) => hornOf(indexOf(name), 1);
    const [small, saloon] = [tone("small car"), tone("saloon")];
    for (const low of [tone("van"), tone("SUV"), tone("delivery van"), tone("box van")]) {
      expect(low.hz[0]).toBeLessThan(saloon.hz[0]);
      expect(low.thin).toBeLessThan(saloon.thin);
    }
    expect(small.hz[0]).toBeGreaterThan(saloon.hz[0]);
    expect(small.thin).toBeGreaterThan(saloon.thin);
    // The tiny car is higher still, but not as high as the beep of the buggy.
    expect(tone("tiny car").hz[0]).toBeGreaterThan(1.05 * small.hz[0]);
    expect(tone("tiny car").hz[0]).toBeLessThan(hornOf(BUGGY, 1).hz[0]);
    expect(tone("tiny car").thin).toBeGreaterThan(small.thin);
  });

  it("is the lower the larger a van is (REQ-103)", () => {
    const low = ["van", "delivery van", "high-roof van", "box van"].map(
      (name) => hornOf(indexOf(name), 0).hz[0],
    );
    expect(low).toEqual(low.toSorted((a, b) => b - a));
    expect(low[3]).toBeGreaterThan(hornOf(BUS, 0).hz[0]);
  });

  it("differs between all types of the traffic, with two tones about a third apart", () => {
    const types = [...new Set([...CAR_MIX, HIGH_VAN, BOX_VAN, TINY_CAR])].map((variant) =>
      hornOf(variant, 1),
    );
    expect(new Set(types.map(({ hz }) => hz[0])).size).toBe(types.length);
    for (const { hz } of types) {
      expect(cents(hz[1], hz[0])).toBeGreaterThan(300);
      expect(cents(hz[1], hz[0])).toBeLessThan(450);
    }
  });

  it("is at most 25 cents off, another way for each car, and always the same for one", () => {
    const pitches = Array.from({ length: 200 }, (_, id) => cents(hornOf(1, id).hz[0], 400));
    expect(Math.max(...pitches)).toBeLessThanOrEqual(25);
    expect(Math.max(...pitches)).toBeGreaterThan(20);
    expect(Math.min(...pitches)).toBeGreaterThanOrEqual(-25);
    expect(Math.min(...pitches)).toBeLessThan(-20);
    expect(hornOf(1, 7)).toEqual(hornOf(1, 7));
    // A type without a horn of its own has that of the first one.
    expect(hornOf(99, 7)).toEqual(hornOf(0, 7));
  });

  it("is that of the menu's vehicle for a red car, a buggy and a school bus (REQ-103)", () => {
    for (const [variant, id] of [
      [RED_CAR, "hatchback"],
      [BUGGY, "buggy"],
      [BUS, "bus"],
    ] as const) {
      const own = ownHornOf(id) as DiscHorn;
      const { hz, thin } = hornOf(variant, 1);
      // Two of a kind differ by a few cents.
      hz.forEach((tone, i) => expect(tone / (own.tones[i] as number)).toBeCloseTo(1, 1));
      expect(thin).toBe(own.thin);
    }
  });

  it("sounds once, or twice for a double tap", () => {
    expect(strokesOf("tap", 0.12)).toEqual([[0, 0.12]]);
    expect(strokesOf("long", 2)).toEqual([[0, 2]]);
    const [first, second] = strokesOf("double", 0.36);
    expect(first).toEqual([0, 0.12]);
    expect(second?.[0]).toBeCloseTo(0.24, 9);
    expect(second?.[1]).toBeCloseTo(0.12, 9);
  });
});

describe("REQ-078 a horn in the ear of the player", () => {
  it("comes from the side of the car", () => {
    expect(hearHorn(at(20, 0), ear).pan).toBeCloseTo(0.85, 9);
    expect(hearHorn(at(-20, 0), ear).pan).toBeCloseTo(-0.85, 9);
    expect(hearHorn(at(0, 20), ear).pan).toBeCloseTo(0, 9);
    // Very near it is heard from both sides.
    expect(hearHorn(at(1, 0), ear).pan).toBeCloseTo(0.85 / 3, 9);
    // The camera turned round.
    expect(hearHorn(at(20, 0), { ...ear, rightX: -1 }).pan).toBeCloseTo(-0.85, 9);
  });

  it("gets quieter and duller with the distance", () => {
    const heard = [5, 20, 100, 249].map((x) => hearHorn(at(x, 0), ear));
    expect(heard.map(({ gain }) => gain)).toEqual([1, 0.25, 0.05, 5 / 249]);
    const airs = heard.map(({ cutoff }) => Math.round(cutoff));
    expect(airs).toEqual([8514, 7207, 2963, 700]);
    expect(hearHorn(at(250, 0), ear).gain).toBe(0);
    // High above, in the airplane.
    expect(hearHorn(at(0, 0), { ...ear, height: 50 }).gain).toBe(0.1);
  });

  it("is a little higher while the car comes nearer, and lower when it goes away", () => {
    const pitch = (vx: number, change: Partial<HornEar> = {}) =>
      hearHorn(at(20, 0, { vx }), { ...ear, ...change }).cents;
    expect(pitch(-14)).toBeCloseTo(-1200 * Math.log2(1 - 14 / 343), 9);
    expect(pitch(-14)).toBeGreaterThan(70);
    expect(pitch(14)).toBeLessThan(-65);
    // Side by side at the same speed nothing changes.
    expect(pitch(14, { vx: 14 })).toBeCloseTo(0, 9);
    expect(pitch(500)).toBe(pitch(60));
    expect(pitch(-500)).toBe(pitch(-60));
  });

  it("REQ-075 is half as loud at night, and otherwise the same", () => {
    const day = hearHorn(at(20, 5), ear);
    light.set({ lamps: 1 });
    expect(hearHorn(at(20, 5), ear)).toEqual({ ...day, gain: day.gain / 2 });
  });
});
