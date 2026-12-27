// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-030: hold R to repair the car, from 0 to 100 % in 3 s, free.
import { describe, expect, it } from "vitest";
import { FULL_HEALTH, type DamageState } from "../../../src/car/damage";
import { REPAIR_REACH, REPAIR_SECONDS, canRepair, stepRepair } from "../../../src/car/repair";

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
  /** Pictures until the car is whole. A picture takes as long as `frame` says. */
  function untilWhole(health: number, frame: (n: number) => number) {
    let damage = damaged(health);
    let carry = 0;
    let seconds = 0;
    for (let n = 0; damage.health < 100 && n < 10_000; n++) {
      seconds += frame(n);
      ({ damage, carry } = stepRepair(damage, carry, frame(n), true));
    }
    return seconds;
  }

  it.each([10, 30, 60, 144])(
    "makes the car whole in 3 s, and in 1.5 s from half, at %i Hz",
    (hz) => {
      for (const [health, seconds] of [
        [0, REPAIR_SECONDS],
        [50, 1.5],
      ] as const) {
        const took = untilWhole(health, () => 1 / hz);
        expect(took).toBeGreaterThan(seconds - 1e-6);
        expect(took).toBeLessThan(seconds + 1 / hz + 1e-6);
      }
      expect(REPAIR_SECONDS).toBe(3);
    },
  );

  it("takes as long when the pictures come unevenly", () => {
    const took = untilWhole(0, (n) => (n % 7 === 0 ? 0.09 : 1 / 70));
    expect(took).toBeGreaterThan(3 - 1e-6);
    expect(took).toBeLessThan(3.09 + 1e-6);
  });

  it("stops at the value of now when R is let go, and goes on from there", () => {
    expect(hold(0, 1.5).health).toBe(50);
    expect(stepRepair(damaged(50), 0.9, STEP, false).damage.health).toBe(50);
    expect(hold(50, 0.75).health).toBe(75);
  });

  it("gives one point per 0.03 s, not before", () => {
    expect(stepRepair(damaged(40), 0, 0.029, true).damage.health).toBe(40);
    expect(stepRepair(damaged(40), 0, 0.03, true).damage.health).toBe(41);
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
    const step = stepRepair(damaged(80), 0, 0.03, true);
    expect(step.restored).toBe(1);
    expect(step.fraction).toBeCloseTo(1 / 20, 12);
    const last = stepRepair(damaged(99), 0, 0.1, true);
    expect(last.fraction).toBe(1);
  });

  it("repairs in the car or on foot within 4 m, never a wreck", () => {
    expect(REPAIR_REACH).toBe(4);
    expect(canRepair("car", 0, false)).toBe(true);
    expect(canRepair("walk", 3.99, false)).toBe(true);
    expect(canRepair("walk", 4, false)).toBe(true);
    expect(canRepair("walk", 4.01, false)).toBe(false);
    expect(canRepair("fly", 1, false)).toBe(false);
    expect(canRepair("car", 0, true)).toBe(false);
    expect(canRepair("walk", 1, true)).toBe(false);
  });
});
