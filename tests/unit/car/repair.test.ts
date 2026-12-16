// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-030: hold R to repair the car, 10 % health per second, free.
import { describe, expect, it } from "vitest";
import { FULL_HEALTH, type DamageState } from "../../../src/car/damage";
import { REPAIR_PER_SECOND, REPAIR_REACH, canRepair, stepRepair } from "../../../src/car/repair";

const damaged = (health: number): DamageState => ({ ...FULL_HEALTH, health });
const STEP = 1 / 60;

/** Holds R for `seconds` in 60 Hz steps. */
function hold(health: number, seconds: number) {
  let damage = damaged(health);
  let carry = 0;
  let restored = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    const step = stepRepair(damage, carry, STEP, true);
    damage = step.damage;
    carry = step.carry;
    restored += step.restored;
  }
  return { health: damage.health, restored };
}

describe("repair", () => {
  it("gives back 10 points per second held", () => {
    expect(REPAIR_PER_SECOND).toBe(10);
    expect(hold(40, 1).health).toBe(50);
    expect(hold(40, 3).health).toBe(70);
    expect(hold(40, 0.5).health).toBe(45);
  });

  it("gives one point per 0.1 s, not before", () => {
    expect(hold(40, 0.09).health).toBe(40);
    expect(hold(40, 0.1).health).toBe(41);
  });

  it("stops at 100 % and keeps no carry there", () => {
    expect(hold(95, 2)).toEqual({ health: 100, restored: 5 });
    const full = stepRepair(FULL_HEALTH, 0.5, STEP, true);
    expect(full).toEqual({ damage: FULL_HEALTH, carry: 0, restored: 0, fraction: 0 });
  });

  it("does nothing and forgets the carry without R", () => {
    const step = stepRepair(damaged(40), 0.9, STEP, false);
    expect(step).toEqual({ damage: damaged(40), carry: 0, restored: 0, fraction: 0 });
  });

  it("reports the share of the missing health it restored", () => {
    const step = stepRepair(damaged(80), 0, 0.1, true);
    expect(step.restored).toBe(1);
    expect(step.fraction).toBeCloseTo(1 / 20, 12);
    const last = stepRepair(damaged(99), 0, 0.1, true);
    expect(last.fraction).toBe(1);
  });

  it("repairs in the car or on foot within 3 m, never a wreck", () => {
    expect(REPAIR_REACH).toBe(3);
    expect(canRepair("car", 0, false)).toBe(true);
    expect(canRepair("walk", 2.99, false)).toBe(true);
    expect(canRepair("walk", 3, false)).toBe(true);
    expect(canRepair("walk", 3.01, false)).toBe(false);
    expect(canRepair("fly", 1, false)).toBe(false);
    expect(canRepair("car", 0, true)).toBe(false);
    expect(canRepair("walk", 1, true)).toBe(false);
  });
});
