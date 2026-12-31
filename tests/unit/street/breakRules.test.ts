// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: what it takes to break each kind of obstacle, on both sides of its limit.
// REQ-076: the damage of a hit at a tree below that limit.
import { describe, expect, it } from "vitest";
import { impactCost } from "../../../src/car/damage";
import { buggy, redHatchback, tank } from "../../../src/car/spec";
import {
  BREAK_RULES,
  breakLimit,
  breaksAt,
  hitDamage,
  LEAST_CAR_MASS,
  softened,
  speedKept,
  yields,
  treeKind,
  type BreakKind,
} from "../../../src/street/breakRules";

const RED = redHatchback.mass;
const LIMITS: Record<BreakKind, number> = {
  fence: 2,
  hedge: 2,
  wall: 35,
  smallTree: 35,
  bigTree: 50,
  bench: 15,
  bin: 10,
  busShelter: 35,
  bikeStand: 25,
  bicycle: 8,
  postBox: 25,
  camera: 35,
  goal: 25,
  floodlight: 50,
  hoop: 35,
  table: 35,
  play: 35,
  mat: 10,
  parkedCar: 25,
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
    expect(breakLimit("bigTree", 4 * RED)).toBe(25);
    expect(breaksAt("bigTree", 25, 4 * RED)).toBe(true);
    expect(breaksAt("bigTree", 24.9, 4 * RED)).toBe(false);
    expect(breakLimit("bench", RED / 2)).toBeCloseTo(15 * Math.SQRT2, 12);
    expect(speedKept("bigTree", 40_000)).toBeCloseTo(40_000 / (40_000 + (RED * 0.65) / 0.35), 12);
    expect(speedKept("bigTree", 40_000)).toBeGreaterThan(0.94);
    expect(speedKept("bigTree", RED / 2)).toBeLessThan(0.35);
  });

  // The table in docs/tech.md ("Things that break"): the limits in km/h of the three vehicles.
  const TABLE: Record<BreakKind, readonly [red: number, buggy: number, tank: number]> = {
    fence: [2, 2, 0.3],
    hedge: [2, 2, 0.3],
    wall: [35, 44.9, 5.1],
    smallTree: [35, 44.9, 5.1],
    bigTree: [50, 64.1, 7.2],
    bench: [15, 19.2, 2.2],
    bin: [10, 12.8, 1.4],
    busShelter: [35, 44.9, 5.1],
    bikeStand: [25, 32.1, 3.6],
    bicycle: [8, 10.3, 1.2],
    postBox: [25, 32.1, 3.6],
    camera: [35, 44.9, 5.1],
    goal: [25, 32.1, 3.6],
    floodlight: [50, 64.1, 7.2],
    hoop: [35, 44.9, 5.1],
    table: [35, 44.9, 5.1],
    play: [35, 44.9, 5.1],
    mat: [10, 12.8, 1.4],
    parkedCar: [25, 32.1, 3.6],
  };
  it.each(Object.entries(TABLE) as [BreakKind, readonly number[]][])(
    "%s has the limits of the table for the red car, the buggy and the tank (REQ-058)",
    (kind, limits) => {
      const of = [redHatchback, buggy, tank].map(({ mass }) => +breakLimit(kind, mass).toFixed(1));
      expect(of).toEqual(limits);
    },
  );

  it.each(["fence", "hedge"] as const)(
    "lets no car need more speed at a %s than the red one",
    (kind) => {
      for (const mass of [LEAST_CAR_MASS, buggy.mass, RED]) {
        expect(breaksAt(kind, 2, mass)).toBe(true);
        expect(breaksAt(kind, 1.9, mass)).toBe(false);
        expect(yields(kind, mass)).toBe(true);
      }
      // A bus of 9 t.
      expect(breakLimit(kind, 9000)).toBeCloseTo(0.75, 2);
    },
  );

  it("the railing of a bridge keeps its 15 km/h and yields to no push", () => {
    expect(breakLimit("railing", RED)).toBe(15);
    expect(breakLimit("railing", buggy.mass)).toBeCloseTo(19.2, 1);
    expect(yields("railing", RED)).toBe(false);
    expect(BREAK_RULES.railing).toEqual({ kmh: 15, keep: 0.95, harm: 0.2, sound: "wood" });
  });

  it("a bicycle with its rider breaks a hedge, and nothing else however fast it is (REQ-093)", () => {
    for (const mass of [90, LEAST_CAR_MASS - 1]) {
      expect(breakLimit("hedge", mass)).toBe(2);
      expect(yields("hedge", mass)).toBe(true);
      for (const kind of [...kinds.map(([name]) => name), "railing"] as const) {
        if (kind === "hedge") continue;
        expect(breaksAt(kind, 1000, mass)).toBe(false);
        expect(yields(kind, mass)).toBe(false);
      }
    }
    // At 35 km/h, its speed with the boost, it loses less than the 1.5 m/s of a bump (pedal.ts).
    expect((35 / 3.6) * (1 - speedKept("hedge", 90))).toBeLessThan(1.4);
  });

  it("harms a vehicle by the speed that it loses: the buggy more, the tank not at all", () => {
    const cost = (mass: number, kind: BreakKind, kmh: number) =>
      impactCost(softened(kind, kmh / 3.6, mass) * 3.6);
    const lost = (mass: number) => 1 - speedKept("bigTree", mass);
    expect(softened("bigTree", 20, buggy.mass)).toBeCloseTo((20 * lost(buggy.mass)) / 0.65, 9);
    expect(softened("bigTree", 20, RED)).toBeCloseTo(20, 9);
    expect(cost(buggy.mass, "bigTree", 80)).toBeGreaterThan(cost(RED, "bigTree", 80));
    for (const [kind] of kinds) expect(cost(tank.mass, kind, 60)).toBe(0);
  });

  // Owner 2026-12-22: "only houses are indestructible".
  it("fells every tree from 50 km/h with the red car", () => {
    for (const height of [2, 8.9, 9, 40]) expect(breaksAt(treeKind(height), 50, RED)).toBe(true);
  });

  it("calls a tree big from 9 m", () => {
    expect([8.99, 9].map(treeKind)).toEqual(["smallTree", "bigTree"]);
  });

  it("costs no health at a soft mat, and at play equipment as much as at a hoop", () => {
    for (const { mass } of [redHatchback, buggy, tank]) expect(softened("mat", 50, mass)).toBe(0);
    expect(BREAK_RULES.mat).toMatchObject({ keep: 0.6, sound: "ground" });
    expect(BREAK_RULES.play).toEqual({ kmh: 35, keep: 0.7, harm: 0.8, sound: "metal" });
  });

  it("costs no health at a hedge or fence and a lot at a big tree", () => {
    const cost = (kind: BreakKind, kmh: number) => impactCost(softened(kind, kmh / 3.6, RED) * 3.6);
    // A fence scratches the car as a hit of at most 7 km/h does (A-32); a hedge does nothing.
    expect(softened("fence", 10, RED) * 3.6).toBeCloseTo(7, 9);
    expect(softened("fence", 4, RED) * 3.6).toBeCloseTo(14.4 * 0.2 ** (2 / 3), 9);
    for (const { mass } of [redHatchback, buggy, tank]) {
      expect(softened("fence", 60, mass) * 3.6).toBeLessThanOrEqual(7 + 1e-9);
      expect(softened("hedge", 60, mass)).toBe(0);
    }
    expect([50, 200].map((kmh) => cost("fence", kmh))).toEqual([0, 0]);
    expect([35, 60].map((kmh) => cost("smallTree", kmh))).toEqual([7, 15]);
    expect([50, 60, 100].map((kmh) => cost("bigTree", kmh))).toEqual([15, 19, 41]);
  });
});

describe("REQ-076 the damage of one hit at a tree", () => {
  it("follows the energy of the hit and is whole at the limit", () => {
    expect(hitDamage("bigTree", 25, RED)).toBe(0.25);
    expect(hitDamage("bigTree", 40, RED)).toBeCloseTo(0.64, 12);
    expect(hitDamage("bigTree", 49.9, RED)).toBeCloseTo(0.996, 3);
    expect(hitDamage("bigTree", 50, RED)).toBe(1);
    expect(hitDamage("bigTree", 200, RED)).toBe(1);
    expect(hitDamage("smallTree", 17.5, RED)).toBe(0.25);
    // Four times the mass has the same energy at half the speed.
    expect(hitDamage("bigTree", 20, 4 * RED)).toBeCloseTo(0.64, 12);
  });

  it.each([
    ["the red car at a big tree", "bigTree", RED, 10],
    ["the red car at a small tree", "smallTree", RED, 10],
    ["the buggy at a big tree", "bigTree", buggy.mass, 10],
    ["the tank at a big tree", "bigTree", tank.mass, breakLimit("bigTree", tank.mass) / 2],
    ["the tank at a small tree", "smallTree", tank.mass, breakLimit("smallTree", tank.mass) / 2],
  ] as const)("%s leaves no mark below its least speed", (_, kind, mass, least) => {
    expect(hitDamage(kind, least - 0.01, mass)).toBe(0);
    expect(hitDamage(kind, least, mass)).toBeCloseTo((least / breakLimit(kind, mass)) ** 2, 12);
    expect(hitDamage(kind, least, mass)).toBeGreaterThan(0);
  });
});
