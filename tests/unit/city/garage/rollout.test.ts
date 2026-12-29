// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-105: the garage in fixed steps: closed, opening, rolling out, and open with the tank outside.
import { describe, expect, it } from "vitest";
import {
  createRollout,
  OPENING,
  type Rollout,
  type RolloutPhase,
} from "../../../../src/city/garage/rollout";
import { TANK_IN, TANK_OUT } from "../../../../src/city/garage/site";

const FREE = { ready: true, blocked: () => false };
const BLOCKED = { ready: true, blocked: () => true };
const LATE = { ready: false, blocked: () => false };

function run(rollout: Rollout, seconds: number, now = FREE) {
  const seen = [];
  for (let step = 0; step < Math.round(seconds * 60); step++) {
    rollout.step(now);
    seen.push({ phase: rollout.phase, along: rollout.along, speed: rollout.speed });
  }
  return seen;
}

describe("REQ-105 the garage in steps", () => {
  it("stays closed until somebody presses", () => {
    const rollout = createRollout();
    run(rollout, 60);
    expect(rollout).toMatchObject({ phase: "shut", lift: 0, along: TANK_IN, waits: false });
  });

  it("opens the door in its time, rolls the tank out and stops it on its place", () => {
    const rollout = createRollout();
    expect(rollout.press()).toBe(true);
    expect(rollout.phase).toBe("opening");
    run(rollout, OPENING / 2);
    expect(rollout.lift).toBeCloseTo(0.5, 6);
    // The tank does not move below a door that is still on its way.
    expect(run(rollout, OPENING / 2 - 0.1).every(({ along }) => along === TANK_IN)).toBe(true);
    const way = run(rollout, 20);
    expect(rollout).toMatchObject({ phase: "out", lift: 1, along: TANK_OUT, speed: 0 });
    const rolling = way.filter(({ phase }) => phase === "rolling");
    expect(rolling.length / 60).toBeGreaterThan(5);
    expect(rolling.length / 60).toBeLessThan(15);
    let before = TANK_IN;
    for (const { along } of way) {
      expect(along).toBeGreaterThanOrEqual(before);
      expect(along - before).toBeLessThan(0.03);
      before = along;
    }
    // It comes to rest without a jerk.
    expect(rolling.at(-1)?.speed).toBeLessThan(0.15);
  });

  it("gives one rollout for two presses in one step, and for a press at any later time", () => {
    const rollout = createRollout();
    expect([rollout.press(), rollout.press()]).toEqual([true, false]);
    const order: RolloutPhase[] = [];
    for (let part = 0; part < 40; part++) {
      order.push(...run(rollout, 0.5).map(({ phase }) => phase));
      expect(rollout.press()).toBe(false);
    }
    const changes = order.filter((phase, index) => phase !== order[index - 1]);
    expect(changes).toEqual(["opening", "rolling", "out"]);
    expect(rollout.along).toBe(TANK_OUT);
  });

  it("waits behind the open door while the tank is not built or its way is not free", () => {
    const rollout = createRollout();
    rollout.press();
    run(rollout, OPENING + 5, LATE);
    expect(rollout).toMatchObject({ phase: "opening", lift: 1, along: TANK_IN, waits: false });
    run(rollout, 5, BLOCKED);
    expect(rollout).toMatchObject({ phase: "rolling", along: TANK_IN, waits: true });
    run(rollout, 20);
    expect(rollout).toMatchObject({ phase: "out", along: TANK_OUT, waits: false });
  });

  it("stops soon when somebody steps into its way, and rolls on when the way is free", () => {
    const rollout = createRollout();
    rollout.press();
    run(rollout, OPENING + 4);
    const { along, speed } = rollout;
    expect(speed).toBeGreaterThan(1);
    run(rollout, 3, BLOCKED);
    expect(rollout).toMatchObject({ phase: "rolling", speed: 0, waits: true });
    expect(rollout.along - along).toBeLessThan(0.4);
    run(rollout, 20);
    expect(rollout.phase).toBe("out");
  });

  it("can begin with the tank outside, for a part that starts again", () => {
    const rollout = createRollout("out");
    expect(rollout).toMatchObject({ phase: "out", lift: 1, along: TANK_OUT, speed: 0 });
    expect(rollout.press()).toBe(false);
  });
});
