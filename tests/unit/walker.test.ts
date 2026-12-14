// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  RADIUS,
  RUN_SPEED,
  STEP,
  WALK_SPEED,
  desiredVelocity,
  fixedSteps,
  gaitSwing,
  spawnWalker,
  stepWalker,
  type WalkerWorld,
} from "../../src/game/walker";

const idle = { forward: 0, strafe: 0, run: false };
const ahead = { forward: 1, strafe: 0, run: false };
const open: WalkerWorld = { resolve: (_px, _pz, x, z) => ({ x, z }), heightAt: () => 5 };

function walk(steps: number, input = ahead, yaw = 0, world = open) {
  let state = spawnWalker(0, 0, 0, world);
  for (let i = 0; i < steps; i++) state = stepWalker(state, input, yaw, world);
  return state;
}

describe("constants", () => {
  it("walks at 1.4 m/s, runs at 4 m/s, steps at 60 Hz, radius 0.3 m", () => {
    expect([WALK_SPEED, RUN_SPEED, STEP, RADIUS]).toEqual([1.4, 4, 1 / 60, 0.3]);
  });
});

describe("desiredVelocity", () => {
  it("is zero without input", () => {
    expect(desiredVelocity(idle, 1)).toEqual({ x: 0, z: 0 });
  });
  it("moves forward along the camera yaw", () => {
    const velocity = desiredVelocity(ahead, 0);
    expect(velocity.x).toBeCloseTo(0, 10);
    expect(velocity.z).toBeCloseTo(1.4, 10);
  });
  it("strafes to the camera's right", () => {
    const velocity = desiredVelocity({ forward: 0, strafe: 1, run: false }, 0);
    expect(velocity.x).toBeCloseTo(-1.4, 10);
    expect(velocity.z).toBeCloseTo(0, 10);
  });
  it("keeps the speed on diagonals and runs with Shift", () => {
    const velocity = desiredVelocity({ forward: 1, strafe: 1, run: true }, Math.PI / 2);
    expect(Math.hypot(velocity.x, velocity.z)).toBeCloseTo(4, 10);
    expect(velocity.x).toBeCloseTo(4 / Math.SQRT2, 10);
    expect(velocity.z).toBeCloseTo(4 / Math.SQRT2, 10);
  });
});

describe("spawnWalker", () => {
  it("stands on the ground at rest", () => {
    expect(spawnWalker(3, -4, 1.2, open)).toEqual({
      x: 3,
      y: 5,
      z: -4,
      heading: 1.2,
      vx: 0,
      vz: 0,
      speed: 0,
      stride: 0,
    });
  });
});

describe("stepWalker", () => {
  it("accelerates to walking speed and snaps to the ground", () => {
    const state = walk(120);
    expect(state.vz).toBeCloseTo(WALK_SPEED, 6);
    expect(state.speed).toBeCloseTo(WALK_SPEED, 6);
    expect(state.y).toBe(5);
    expect(state.z).toBeGreaterThan(1.4 * 2 - 0.2);
    expect(state.z).toBeLessThan(1.4 * 2);
  });
  it("runs at 4 m/s with Shift", () => {
    expect(walk(120, { forward: 1, strafe: 0, run: true }).speed).toBeCloseTo(RUN_SPEED, 6);
  });
  it("slows down without input", () => {
    let state = walk(60);
    for (let i = 0; i < 5; i++) state = stepWalker(state, idle, 0, open);
    expect(state.speed).toBeCloseTo(walk(60).speed * (5 / 6) ** 5, 6);
  });
  it("comes to a full stop below 0.05 m/s, so the legs return to rest", () => {
    let state = walk(60);
    for (let i = 0; i < 30; i++) state = stepWalker(state, idle, 0, open);
    expect([state.vx, state.vz, state.speed]).toEqual([0, 0, 0]);
  });
  it("turns toward the movement direction at a limited rate", () => {
    const state = stepWalker(spawnWalker(0, 0, 0, open), ahead, -Math.PI / 2, open);
    expect(state.heading).toBeCloseTo(-10 * STEP, 10);
  });
  it("turns the short way across ±π", () => {
    const left = stepWalker(spawnWalker(0, 0, 3, open), ahead, -3, open);
    expect(left.heading).toBeCloseTo(3 + 10 * STEP, 10);
    const right = stepWalker(spawnWalker(0, 0, -3, open), ahead, 3, open);
    expect(right.heading).toBeCloseTo(-3 - 10 * STEP, 10);
  });
  it("faces the movement direction once the turn is done", () => {
    expect(walk(60, ahead, 0.5).heading).toBeCloseTo(0.5, 10);
  });
  it("keeps the heading while standing still", () => {
    expect(walk(30, idle).heading).toBe(0);
  });
  it("takes the actual movement after collision as velocity", () => {
    const wall: WalkerWorld = { resolve: (px, pz) => ({ x: px, z: pz }), heightAt: () => 0 };
    const state = walk(30, ahead, 0, wall);
    expect([state.x, state.z, state.vx, state.vz, state.speed]).toEqual([0, 0, 0, 0, 0]);
  });
  it("advances the stride with the distance walked", () => {
    const state = walk(60);
    expect(state.stride).toBeCloseTo((state.z * 2 * Math.PI) / 1.5, 6);
  });
});

describe("gaitSwing", () => {
  it("is zero at rest", () => {
    expect(gaitSwing(1, 0)).toBe(0);
  });
  it("swings with the stride, wider when running", () => {
    expect(gaitSwing(Math.PI / 2, WALK_SPEED / 2)).toBeCloseTo(0.25, 10);
    expect(gaitSwing(Math.PI / 2, WALK_SPEED)).toBeCloseTo(0.5, 10);
    expect(gaitSwing(Math.PI / 2, RUN_SPEED)).toBeCloseTo(0.8, 10);
    expect(gaitSwing(-Math.PI / 2, 10)).toBeCloseTo(-0.8, 10);
  });
});

describe("fixedSteps", () => {
  it("runs whole 60 Hz steps and keeps the rest", () => {
    const result = fixedSteps(0.004, 0.03);
    expect(result.steps).toBe(2);
    expect(result.rest).toBeCloseTo(0.034 - 2 / 60, 10);
  });
  it("runs no step for a short frame", () => {
    expect(fixedSteps(0, 0.01)).toEqual({ steps: 0, rest: 0.01 });
  });
  it("drops time beyond the step limit after a stall", () => {
    expect(fixedSteps(0, 2, 6)).toEqual({ steps: 6, rest: 0 });
  });
});
