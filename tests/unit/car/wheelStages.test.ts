// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import type { CrashContact } from "../../../src/car/collision";
import { FULL_HEALTH, conditionOf, stepDamage, wheelStage } from "../../../src/car/damage";
import { REPAIR_SECONDS, stepRepair } from "../../../src/car/repair";
import { bendFromDrift, wheelPull } from "../../../src/car/wheelDamage";

const pose = { x: 0, z: 0, heading: 0 };
const wheelHit = (speed: number, extra?: Partial<CrashContact>): CrashContact => ({
  kind: "car",
  point: [0.9, 1.3],
  normal: [-1, 0],
  impactSpeed: speed / 3.6,
  ...extra,
});
const strike = (contact: CrashContact, state = FULL_HEALTH) =>
  stepDamage(state, contact, 0, contact.kind, pose).state;
const clear = (state: typeof FULL_HEALTH) => stepDamage(state, undefined, 1).state;
const stage = (state: typeof FULL_HEALTH) => conditionOf(state).wheelStages.frontLeft;

test("A-35 stages: straight below 30, bent at 30, dangling at 60 or on a second bending hit", () => {
  expect(stage(FULL_HEALTH)).toBe("straight");
  expect(stage(strike(wheelHit(29.99)))).toBe("straight");
  const bent = strike(wheelHit(30));
  expect(stage(bent)).toBe("bent");
  expect(stage(strike(wheelHit(59.99)))).toBe("bent");
  expect(stage(strike(wheelHit(60)))).toBe("dangling");
  expect(stage(strike(wheelHit(29.99), clear(bent)))).toBe("bent");
  expect(stage(strike(wheelHit(30), clear(bent)))).toBe("dangling");
  expect(conditionOf(strike(wheelHit(30), clear(bent))).wheelBends.frontLeft).toBe(2);
});

test("A-35 a kerb strike on a bent wheel makes it dangle; a weak one leaves it bent", () => {
  const kerb = (speed: number) => wheelHit(speed, { kind: "kerb", point: [0.78, 1.3] });
  const bent = strike(kerb(40));
  expect(stage(bent)).toBe("bent");
  expect(stage(strike(kerb(39.99), bent))).toBe("bent");
  expect(stage(strike(kerb(40), bent))).toBe("dangling");
});

test("A-35 a drift never escalates a wheel and never straightens a dangling one", () => {
  const drift = (state: typeof FULL_HEALTH) => bendFromDrift(state, 61 / 3.6, 0.46, 1.51);
  const once = drift(FULL_HEALTH);
  expect(conditionOf(drift(once)).wheelStages.rearRight).toBe("bent");
  const dangling = strike(wheelHit(60, { point: [-0.9, -1.3], normal: [1, 0] }));
  expect(conditionOf(dangling).wheelStages.rearRight).toBe("dangling");
  expect(conditionOf(drift(dangling)).wheelStages.rearRight).toBe("dangling");
});

test("A-35 stage limits by wear value", () => {
  expect([0, 0.001, 1, 1.4999, 1.5, 2].map(wheelStage)).toEqual([
    "straight",
    "bent",
    "bent",
    "bent",
    "dangling",
    "dangling",
  ]);
});

test("A-35 pull per stage: none, 3 degrees, 6 degrees, to the side of the wheel", () => {
  const left = strike(wheelHit(60));
  const right = strike(wheelHit(60, { point: [-0.9, 1.3], normal: [1, 0] }));
  expect(wheelPull(FULL_HEALTH)).toBe(0);
  expect(wheelPull(strike(wheelHit(30)))).toBeCloseTo((3 * Math.PI) / 180, 12);
  expect(wheelPull(left)).toBeCloseTo((6 * Math.PI) / 180, 12);
  expect(wheelPull(right)).toBeCloseTo((-6 * Math.PI) / 180, 12);
});

/** R held as long as it takes to win back this many points (REQ-030). */
const repairBy = (damage: Parameters<typeof stepRepair>[0], points: number) =>
  stepRepair(damage, 0, (points * REPAIR_SECONDS) / 100, true).damage;

test("R walks a dangling wheel back through bent to straight in step with health", () => {
  const dangling = strike(wheelHit(60));
  expect(dangling.health).toBe(81);
  const stages = [];
  let damage = dangling;
  for (const points of [4, 1, 13]) {
    damage = repairBy(damage, points);
    stages.push([damage.health, stage(damage)]);
  }
  expect(stages).toEqual([
    [85, "dangling"],
    [86, "bent"],
    [99, "bent"],
  ]);
  expect(stage(repairBy(damage, 1))).toBe("straight");
});
