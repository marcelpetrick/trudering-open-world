// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-078: why, when and how a driver honks: each threshold from both sides.
import { describe, expect, it } from "vitest";
import {
  BRAKING_SECONDS,
  CUT_IN_SECONDS,
  DANGER_SPEED,
  HARD_BRAKING,
  MANNERS,
  NEAR_MISS_SECONDS,
  ONCOMING_SECONDS,
  aimsAt,
  brakesHard,
  comesTowards,
  cutsIn,
  flashAt,
  honkSeconds,
  temperOf,
  type Ahead,
  type Moving,
} from "../../../src/npc/hornRules";
import { BLOCKED_PASS_SECONDS } from "../../../src/npc/traffic";

describe("REQ-078 tempers", () => {
  it("are 35 % patient, 40 % normal and 25 % impatient, always the same for a driver", () => {
    const tempers = Array.from({ length: 4000 }, (_, id) => temperOf(7, id));
    const part = (temper: string) => tempers.filter((one) => one === temper).length / 4000;
    expect(part("patient")).toBeCloseTo(0.35, 1);
    expect(part("normal")).toBeCloseTo(0.4, 1);
    expect(part("impatient")).toBeCloseTo(0.25, 1);
    expect(Array.from({ length: 4000 }, (_, id) => temperOf(7, id))).toEqual(tempers);
    expect(Array.from({ length: 4000 }, (_, id) => temperOf(8, id))).not.toEqual(tempers);
  });

  it("are all there in the few cars around the player, whatever the seed is", () => {
    for (const seed of [1, 2, 3, 42]) {
      const tempers = new Set(Array.from({ length: 40 }, (_, id) => temperOf(seed, id + 1)));
      expect([seed, tempers.size]).toEqual([seed, 3]);
    }
  });

  it("wait shorter the less patient they are, and honk before they drive round the player", () => {
    const { patient, normal, impatient } = MANNERS;
    for (const key of ["wait", "green", "pause"] as const) {
      expect(patient[key]).toBeGreaterThan(normal[key]);
      expect(normal[key]).toBeGreaterThan(impatient[key]);
    }
    expect(patient.wait).toBeLessThan(BLOCKED_PASS_SECONDS);
    expect(Object.values(MANNERS).map(({ ladder }) => ladder)).toEqual([
      ["tap", "double", "normal"],
      ["tap", "normal", "long"],
      ["double", "normal", "long", "long"],
    ]);
  });

  it("answer a touch and a near miss with a normal or a long honk", () => {
    for (const { danger } of Object.values(MANNERS)) {
      expect(["normal", "long"]).toContain(danger.touched);
      expect(["normal", "long"]).toContain(danger.nearMiss);
    }
  });
});

describe("REQ-078 patterns", () => {
  it("last 0.12 s, 0.36 s, 0.5 s, and a long one 1.2 to 2.5 s", () => {
    const short = (["tap", "double", "normal"] as const).map((one) => honkSeconds(one, 1, 2, 3));
    expect(short).toEqual([0.12, 0.36, 0.5]);
    const long = Array.from({ length: 500 }, (_, id) => honkSeconds("long", 1, id, 1));
    expect(Math.min(...long)).toBeGreaterThanOrEqual(1.2);
    expect(Math.min(...long)).toBeLessThan(1.25);
    expect(Math.max(...long)).toBeLessThan(2.5);
    expect(Math.max(...long)).toBeGreaterThan(2.45);
    expect(honkSeconds("long", 1, 5, 1)).toBe(honkSeconds("long", 1, 5, 1));
    expect(honkSeconds("long", 1, 5, 1)).not.toBe(honkSeconds("long", 1, 5, 2));
  });

  it("flash the headlights twice with a long honk only", () => {
    const lit = Array.from({ length: 200 }, (_, i) => flashAt("long", i / 100));
    const starts = lit.filter((on, i) => on === 1 && lit[i - 1] !== 1);
    expect(starts).toHaveLength(2);
    expect([0, 0.19, 0.21, 0.35, 0.37, 0.55, 0.57, 5].map((at) => flashAt("long", at))).toEqual([
      ...[1, 1, 0, 0, 1, 1, 0, 0],
    ]);
    expect(flashAt("long", Infinity)).toBe(0);
    expect(flashAt("normal", 0)).toBe(0);
  });
});

const ahead = (change: Partial<Ahead> = {}): Ahead => ({
  ...{ speed: 10, gap: 5, pace: 8, along: 1 },
  ...change,
});

describe("REQ-078 reasons", () => {
  it.each([
    ["just closer than 1 s", { gap: 10 * CUT_IN_SECONDS - 0.1 }, true],
    ["farther than 1 s", { gap: 10 * CUT_IN_SECONDS + 0.1 }, false],
    ["at 5 m/s", { speed: DANGER_SPEED, gap: 1 }, true],
    ["slower than 5 m/s", { speed: DANGER_SPEED - 0.1, gap: 1 }, false],
    ["with a player at walking pace", { pace: 1 }, true],
    ["not by a player who stands", { pace: 0.9 }, false],
    ["from the side, turning in", { along: 0.36 }, true],
    ["not by a player who crosses", { along: 0.34 }, false],
  ] as const)("cut in: %s", (_, change, honks) => {
    expect(cutsIn(ahead(change))).toBe(honks);
  });

  it.each([
    ["5 m/s² or more", {}, HARD_BRAKING, true],
    ["less than 5 m/s²", {}, HARD_BRAKING - 0.1, false],
    ["closer than 2 s", { gap: 10 * BRAKING_SECONDS - 0.1 }, 9, true],
    ["farther than 2 s", { gap: 10 * BRAKING_SECONDS + 0.1 }, 9, false],
    ["at 5 m/s", { speed: DANGER_SPEED }, 9, true],
    ["slower than 5 m/s", { speed: DANGER_SPEED - 0.1 }, 9, false],
    ["not by a player who crosses", { along: 0.34 }, 9, false],
  ] as const)("hard braking: %s", (_, change, braking, honks) => {
    expect(brakesHard(ahead(change), braking)).toBe(honks);
  });

  // Both together drive 20 m/s.
  it.each([
    ["within 2.5 s", { gap: 20 * ONCOMING_SECONDS - 0.1 }, 1, 1.3, true],
    ["farther than 2.5 s", { gap: 20 * ONCOMING_SECONDS + 0.1 }, 1, 1.3, false],
    ["on the half of the car", {}, 0.99, 1, true],
    ["on their own half", {}, 1.01, 1, false],
    ["at 3 m/s", { pace: 3 }, 0, 1, true],
    ["slower than 3 m/s", { pace: 2.9 }, 0, 1, false],
    ["nearly head on", { along: -0.71 }, 0, 1, true],
    ["not by a player who crosses", { along: -0.69 }, 0, 1, false],
    ["also when the car stands", { speed: 0 }, 0, 1, true],
  ] as const)("oncoming: %s", (_, change, aside, half, honks) => {
    expect(comesTowards(ahead({ pace: 10, along: -1, ...change }), aside, () => half)).toBe(honks);
  });

  const box = (change: Partial<Moving> = {}): Moving => ({
    ...{ x: 0, z: 0, heading: 0, halfLength: 2, halfWidth: 0.9, vx: 0, vz: 0 },
    ...change,
  });
  it.each([
    // The boxes are 10 m apart less 4 m of their lengths; 6 m in 0.4 s is 15 m/s.
    ["a hit in less than 0.4 s", { z: -10, vz: 6 / NEAR_MISS_SECONDS + 0.1 }, {}, true],
    ["a hit in more than 0.4 s", { z: -10, vz: 6 / NEAR_MISS_SECONDS - 0.1 }, {}, false],
    ["at 5 m/s", { z: -5, vz: 5 }, {}, true],
    ["slower than 5 m/s", { z: -5, vz: 4.9 }, {}, false],
    ["not when the car runs up to a slow player", { z: 5, vz: 2.9 }, { vz: 12 }, false],
    ["when the player drives towards the car", { z: 5, vz: -3 }, { vz: 9 }, true],
    ["not beside the car", { x: 1.9, z: -5, vz: 15 }, {}, false],
    ["not when it is over", { z: 5, vz: 15 }, {}, false],
    ["not far away", { z: -60, vz: 30 }, {}, false],
    ["from the side", { x: -6, heading: Math.PI / 2, vx: 12 }, {}, true],
  ] as const)("near miss: %s", (_, player, car, honks) => {
    expect(aimsAt(box(player), box(car))).toBe(honks);
  });
});
