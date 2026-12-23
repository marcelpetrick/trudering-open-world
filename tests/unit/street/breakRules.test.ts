// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: what it takes to break each kind of obstacle, on both sides of its limit.
import { describe, expect, it } from "vitest";
import { impactCost } from "../../../src/car/damage";
import { redHatchback } from "../../../src/car/spec";
import {
  BREAK_RULES,
  breakLimit,
  breaksAt,
  softened,
  speedKept,
  treeKind,
  type BreakKind,
} from "../../../src/street/breakRules";

const RED = redHatchback.mass;
const LIMITS: Record<BreakKind, number> = {
  fence: 15,
  hedge: 15,
  wall: 35,
  smallTree: 35,
  bigTree: 60,
  bench: 15,
  bin: 10,
  busShelter: 35,
  bikeStand: 25,
  postBox: 25,
  camera: 35,
};
const kinds = Object.entries(LIMITS) as [BreakKind, number][];

describe("break rules (A-57)", () => {
  it.each(kinds)("%s breaks from %d km/h with the red car, not below", (kind, kmh) => {
    expect(breakLimit(kind, RED)).toBe(kmh);
    expect(breaksAt(kind, kmh, RED)).toBe(true);
    expect(breaksAt(kind, kmh - 0.01, RED)).toBe(false);
    expect(speedKept(kind, RED)).toBeCloseTo(BREAK_RULES[kind].keep, 12);
  });

  it("needs less speed and takes less of it with a heavier vehicle, more with a lighter one", () => {
    // Four times the mass has the same energy at half the speed.
    expect(breakLimit("bigTree", 4 * RED)).toBe(30);
    expect(breaksAt("bigTree", 30, 4 * RED)).toBe(true);
    expect(breaksAt("bigTree", 29.9, 4 * RED)).toBe(false);
    expect(breakLimit("fence", RED / 4)).toBe(30);
    expect(speedKept("bigTree", 40_000)).toBeCloseTo(40_000 / (40_000 + (RED * 0.65) / 0.35), 12);
    expect(speedKept("bigTree", 40_000)).toBeGreaterThan(0.94);
    expect(speedKept("bigTree", RED / 2)).toBeLessThan(0.35);
  });

  it("calls a tree big from 9 m", () => {
    expect([8.99, 9].map(treeKind)).toEqual(["smallTree", "bigTree"]);
  });

  it("costs little speed and health at a hedge or fence and a lot at a big tree", () => {
    const cost = (kind: BreakKind, kmh: number) => impactCost(softened(kind, kmh / 3.6) * 3.6);
    expect([15, 50, 100].map((kmh) => cost("fence", kmh))).toEqual([0, 3, 8]);
    expect([15, 50, 100].map((kmh) => cost("hedge", kmh))).toEqual([0, 2, 6]);
    expect([35, 60].map((kmh) => cost("smallTree", kmh))).toEqual([7, 15]);
    expect([60, 100].map((kmh) => cost("bigTree", kmh))).toEqual([19, 41]);
  });
});
