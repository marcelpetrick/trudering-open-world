// SPDX-License-Identifier: GPL-3.0-or-later
// Owner 2026-12-15: a tree or building crash costs 10 %, a car crash 5 %; at 0 % the car explodes.
import { describe, expect, test } from "vitest";
import type { CrashContact } from "../../../src/car/collision";
import {
  CRASH_COST,
  FULL_HEALTH,
  MIN_IMPACT_SPEED,
  REARM_SECONDS,
  stepDamage,
} from "../../../src/car/damage";
import { CAR_STEP_SECONDS } from "../../../src/car/physics";

const tree: CrashContact = { kind: "tree", point: [0, 5], normal: [0, -1], impactSpeed: 8 };

/** Seconds without contact, in fixed ticks. */
function clear(state: typeof FULL_HEALTH, seconds: number) {
  let next = state;
  for (let tick = 0; tick < Math.round(seconds / CAR_STEP_SECONDS); tick++) {
    next = stepDamage(next, undefined, CAR_STEP_SECONDS).state;
  }
  return next;
}

describe("crash damage", () => {
  test("costs 10 % for a tree or a building and 5 % for another car", () => {
    expect(CRASH_COST).toEqual({ tree: 10, building: 10, car: 5 });
    expect(FULL_HEALTH.health).toBe(100);
    for (const [kind, health] of [
      ["tree", 90],
      ["building", 90],
      ["car", 95],
    ] as const) {
      const { state, crash } = stepDamage(FULL_HEALTH, { ...tree, kind }, CAR_STEP_SECONDS);
      expect(state.health).toBe(health);
      expect(crash).toEqual({ ...tree, kind, cost: CRASH_COST[kind], health });
    }
  });

  test("ten tree crashes step the health down 100, 90, ... 0 and never below", () => {
    let state = FULL_HEALTH;
    const steps: number[] = [];
    for (let crash = 0; crash < 11; crash++) {
      state = stepDamage(clear(state, 1), tree, CAR_STEP_SECONDS).state;
      steps.push(state.health);
    }
    expect(steps).toEqual([90, 80, 70, 60, 50, 40, 30, 20, 10, 0, 0]);
  });

  test("an impact below about 2 m/s is a touch, not a crash", () => {
    expect(MIN_IMPACT_SPEED).toBe(2);
    const slow = stepDamage(FULL_HEALTH, { ...tree, impactSpeed: 1.99 }, CAR_STEP_SECONDS);
    expect(slow.state.health).toBe(100);
    expect(slow.crash).toBeUndefined();
    const edge = stepDamage(FULL_HEALTH, { ...tree, impactSpeed: 2 }, CAR_STEP_SECONDS);
    expect(edge.state.health).toBe(90);
  });

  test("scraping along a trunk counts once: contact must end for 0.5 s before the next crash", () => {
    expect(REARM_SECONDS).toBe(0.5);
    let state = FULL_HEALTH;
    let crashes = 0;
    // Two seconds of contact in every second tick (the car bounces and is pushed back on).
    for (let tick = 0; tick < 120; tick++) {
      const step = stepDamage(state, tick % 2 === 0 ? tree : undefined, CAR_STEP_SECONDS);
      state = step.state;
      if (step.crash) crashes++;
    }
    expect(crashes).toBe(1);
    expect(state.health).toBe(90);
    const contact = stepDamage(state, tree, CAR_STEP_SECONDS).state;
    // Exactly 29 clear ticks are too few. Exactly 30 are enough.
    expect(stepDamage(clear(contact, 29 / 60), tree, CAR_STEP_SECONDS).crash).toBeUndefined();
    expect(stepDamage(clear(contact, 30 / 60), tree, CAR_STEP_SECONDS).crash?.health).toBe(80);
  });

  test("a slow touch also restarts the clear time", () => {
    const hit = stepDamage(FULL_HEALTH, tree, CAR_STEP_SECONDS).state;
    const touched = stepDamage(clear(hit, 0.4), { ...tree, impactSpeed: 0.5 }, CAR_STEP_SECONDS);
    expect(touched.state.contacts.get("tree")).toBe(0);
    expect(stepDamage(clear(touched.state, 0.4), tree, CAR_STEP_SECONDS).crash).toBeUndefined();
  });

  test("separate trunks count even when the first trunk is still debounced", () => {
    const first = {};
    const second = {};
    const hit = stepDamage(FULL_HEALTH, tree, CAR_STEP_SECONDS, first);
    const other = stepDamage(hit.state, { ...tree, point: [1, 5] }, CAR_STEP_SECONDS, second);
    expect(other.crash?.health).toBe(80);
    expect(stepDamage(other.state, tree, CAR_STEP_SECONDS, first).crash).toBeUndefined();
  });
});
