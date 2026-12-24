// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { gaitPose, spawnGait } from "../../src/character/gait";
import {
  RADIUS,
  RUN_SPEED,
  STEP,
  WALK_SPEED,
  blendWalker,
  desiredVelocity,
  fixedSteps,
  frameSeconds,
  gaitSwing,
  limitWalker,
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
  it("stands on the ground at rest, with the figure's ground and both feet at the ground height", () => {
    expect(spawnWalker(3, -4, 1.2, open)).toEqual({
      x: 3,
      y: 5,
      z: -4,
      heading: 1.2,
      vx: 0,
      vz: 0,
      speed: 0,
      yawRate: 0,
      stride: spawnGait(5, { x: 3, z: -4, heading: 1.2, turnRate: 0 }, () => 5),
    });
    expect(spawnGait(5).base).toBe(5);
    expect(spawnGait(5).feet.map((foot) => foot.ground)).toEqual([5, 5]);
  });
  it("stands each foot flat on the slope under it (REQ-043)", () => {
    const slope: WalkerWorld = {
      resolve: (_x0, _z0, x, z) => ({ x, z }),
      heightAt: (_x, z) => 0.1 * z,
    };
    const { stride } = spawnWalker(0, 0, 0, slope);
    for (const foot of stride.feet) {
      // The feet turn out a little, so the slope along each foot is a bit less than 10 %.
      expect(foot.slope).toBeCloseTo(Math.atan(0.1 * Math.cos(foot.yaw)), 10);
      expect(foot.slope).toBeGreaterThan(0.098);
      expect(foot.ground).toBeCloseTo(0.1 * foot.z, 10);
    }
    // The figure's ground never stands above a planted foot.
    expect(stride.base).toBe(Math.min(...stride.feet.map((foot) => foot.ground)));
    expect(stride.base).toBeLessThan(0);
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
  it("turns toward the movement direction along the critically damped spring", () => {
    const state = stepWalker(spawnWalker(0, 0, 0, open), ahead, -Math.PI / 2, open);
    const t = 14 * STEP;
    expect(state.heading).toBeCloseTo((-Math.PI / 2) * (1 - (1 + t) * Math.exp(-t)), 12);
    expect(state.yawRate).toBeCloseTo((-Math.PI / 2) * 14 * t * Math.exp(-t), 12);
  });
  it("turns the short way across ±π", () => {
    const left = stepWalker(spawnWalker(0, 0, 3, open), ahead, -3, open);
    expect(left.heading).toBeGreaterThan(3);
    const right = stepWalker(spawnWalker(0, 0, -3, open), ahead, 3, open);
    expect(right.heading).toBeLessThan(-3);
    expect(left.heading - 3).toBeCloseTo(-3 - right.heading, 12);
  });
  it("keeps turning a little after the keys are released, then stops", () => {
    let state = walk(3, ahead, 1);
    const turning = state.heading;
    state = stepWalker(state, idle, 1, open);
    expect(state.heading).toBeGreaterThan(turning);
    for (let i = 0; i < 120; i++) state = stepWalker(state, idle, 1, open);
    expect(Math.abs(state.yawRate)).toBeLessThan(1e-6);
  });
  it("faces the movement direction once the turn is done", () => {
    expect(walk(120, ahead, 0.5).heading).toBeCloseTo(0.5, 6);
  });
  it("keeps the heading while standing still", () => {
    expect(walk(30, idle).heading).toBe(0);
  });
  it("takes the actual movement after collision as velocity", () => {
    const wall: WalkerWorld = { resolve: (px, pz) => ({ x: px, z: pz }), heightAt: () => 0 };
    const state = walk(30, ahead, 0, wall);
    expect([state.x, state.z, state.vx, state.vz, state.speed]).toEqual([0, 0, 0, 0, 0]);
  });
  it("advances the gait phase by the distance walked over the cycle length", () => {
    const before = walk(119);
    const after = stepWalker(before, ahead, 0, open);
    expect(after.stride.phase - before.stride.phase).toBeCloseTo((after.z - before.z) / 1.5, 10);
  });
  it("does not step while pushing against a wall", () => {
    const wall: WalkerWorld = { resolve: (px, pz) => ({ x: px, z: pz }), heightAt: () => 0 };
    const state = walk(60, ahead, 0, wall);
    expect(state.stride.phase).toBe(spawnWalker(0, 0, 0, wall).stride.phase);
    expect(state.stride.move).toBe(0);
  });
});

describe("a walk to the east", () => {
  it("is as fast as one to the south, from any place", () => {
    const start = spawnWalker(-20, 7, Math.PI / 2, open);
    let state = start;
    for (let i = 0; i < 120; i++) state = stepWalker(state, ahead, Math.PI / 2, open);
    const south = walk(120);
    expect(state.x + 20).toBeCloseTo(south.z, 9);
    expect(state.z).toBeCloseTo(7, 9);
    expect([state.vx, state.vz]).toEqual([expect.closeTo(WALK_SPEED, 6), expect.closeTo(0, 9)]);
    expect(state.speed).toBeCloseTo(WALK_SPEED, 6);
    // One step without keys keeps most of the speed.
    expect(stepWalker(state, idle, 0, open).vx).toBeCloseTo((state.vx * 5) / 6, 9);
  });
});

it("turns to the side on a step to the side", () => {
  // The camera looks along +z, so the target speed along z is exactly 0.
  const right = walk(120, { forward: 0, strafe: 1, run: false });
  expect(right.heading).toBeCloseTo(-Math.PI / 2, 6);
});

describe("limitWalker", () => {
  const contains = (x: number, z: number) => Math.hypot(x, z) <= 10;
  it("lets the walker move and slide inside the area", () => {
    const resolve = limitWalker((_px, _pz, x, z) => ({ x: x - 0.5, z }), contains);
    expect(resolve(1, 2, 3, 4)).toEqual({ x: 2.5, z: 4 });
  });
  it("keeps the last place at the edge, also when a wall pushes the walker over it", () => {
    const free = limitWalker((_px, _pz, x, z) => ({ x, z }), contains);
    expect(free(9, 1, 11, 1)).toEqual({ x: 9, z: 1 });
    const pushed = limitWalker((_px, _pz, x, z) => ({ x: x + 5, z }), contains);
    expect(pushed(8, 1, 9, 1)).toEqual({ x: 8, z: 1 });
  });
});

describe("gaitSwing", () => {
  it("is the figure pose of the gait", () => {
    const state = walk(40);
    expect(gaitSwing(state.stride, state.speed)).toEqual(gaitPose(state.stride, state.speed));
  });
});

describe("blendWalker", () => {
  const a = walk(30, ahead, 0.4);
  const b = stepWalker(a, ahead, 0.4, open);
  it("draws the earlier step at 0 and the later step at 1", () => {
    const start = blendWalker(a, b, 0);
    expect([start.x, start.y, start.z, start.heading]).toEqual([a.x, a.y, a.z, a.heading]);
    expect(JSON.stringify(start.pose)).toBe(JSON.stringify(gaitSwing(a.stride, a.speed)));
    const end = blendWalker(a, b, 1);
    expect(end.x).toBeCloseTo(b.x, 12);
    expect(end.z).toBeCloseTo(b.z, 12);
    expect(end.heading).toBeCloseTo(b.heading, 12);
    expect(end.pose.pelvis.y).toBeCloseTo(gaitSwing(b.stride, b.speed).pelvis.y, 12);
  });
  it("blends position and heading in between", () => {
    const half = blendWalker(a, b, 0.5);
    expect(half.z).toBeCloseTo((a.z + b.z) / 2, 12);
    expect(half.heading).toBeCloseTo((a.heading + b.heading) / 2, 12);
  });
  it("blends the height and the figure's ground on a slope", () => {
    const slope: WalkerWorld = {
      resolve: (_px, _pz, x, z) => ({ x, z }),
      heightAt: (_x, z) => 3 + 0.1 * z,
    };
    const low = walk(100, ahead, 0, slope);
    const high = stepWalker(low, ahead, 0, slope);
    expect(high.y).toBeGreaterThan(low.y);
    const quarter = blendWalker(low, { ...high, stride: { ...high.stride, base: 4 } }, 0.25);
    expect(quarter.y).toBeCloseTo(0.75 * low.y + 0.25 * high.y, 12);
    expect(quarter.figureY).toBeCloseTo(0.75 * low.stride.base + 0.25 * 4, 12);
  });
  it("reuses a render buffer without changing a previous snapshot", () => {
    const snapshot = blendWalker(a, b, 0.25);
    const out = blendWalker(a, b, 0);
    const pose = out.pose;
    const feet = pose.feet;
    const firstFoot = feet[0];
    expect(blendWalker(a, b, 0.5, out)).toBe(out);
    expect(out.pose).toBe(pose);
    expect(out.pose.feet).toBe(feet);
    expect(out.pose.feet[0]).toBe(firstFoot);
    expect(out).toEqual(blendWalker(a, b, 0.5));
    expect(snapshot).toEqual(blendWalker(a, b, 0.25));
  });
  it("blends the heading the short way across ±π", () => {
    const left = { ...a, heading: 3.1 };
    const right = { ...b, heading: -3.1 };
    expect(blendWalker(left, right, 0.5).heading).toBeCloseTo(Math.PI, 12);
  });
});

describe("frameSeconds", () => {
  it("is the time since the last frame, at most the longest frame", () => {
    expect(frameSeconds(1_250, 1_000, 0.5)).toBe(0.25);
    expect(frameSeconds(9_000, 1_000, 0.5)).toBe(0.5);
  });

  it("is never negative: the first frame can carry a time from before the loop began", () => {
    expect(frameSeconds(1_000, 5_700, 0.5)).toBe(0);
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
  it("keeps the rest at exactly the step limit", () => {
    const { steps, rest } = fixedSteps(0, 6.5 / 60, 6);
    expect(steps).toBe(6);
    expect(rest).toBeCloseTo(0.5 / 60, 10);
  });
  it("drops time beyond the step limit after a stall", () => {
    expect(fixedSteps(0, 2, 6)).toEqual({ steps: 6, rest: 0 });
  });
});

describe("turn easing (owner 2026-12-15)", () => {
  it("ends a 180° turn within 2° in 0.5 s, without overshoot", () => {
    let state = spawnWalker(0, 0, 0, open);
    let fastest = 0;
    let previous = state.heading;
    let settled = Infinity;
    let overshoot = 0;
    for (let i = 1; i <= 60; i++) {
      state = stepWalker(state, ahead, Math.PI - 1e-9, open);
      fastest = Math.max(fastest, Math.abs(state.heading - previous) / STEP);
      previous = state.heading;
      overshoot = Math.max(overshoot, state.heading - Math.PI);
      if (settled === Infinity && Math.abs(Math.PI - state.heading) < (2 * Math.PI) / 180) {
        settled = i * STEP;
      }
    }
    console.log(
      `180° turn: within 2° after ${settled.toFixed(3)} s, peak ${fastest.toFixed(1)} rad/s`,
    );
    expect(settled).toBe(28 * STEP);
    // Owner 2026-12-15: keep the researched spring; its 180° peak is about 16.1 rad/s (922°/s).
    expect(fastest).toBeGreaterThan(15.9);
    expect(fastest).toBeLessThan(16.3);
    expect(overshoot).toBeLessThan((0.5 * Math.PI) / 180);
  });
  it("turns 90° at a peak of about 8 rad/s (460°/s), below the old constant 10 rad/s", () => {
    let state = spawnWalker(0, 0, 0, open);
    let fastest = 0;
    for (let i = 0; i < 60; i++) {
      const next = stepWalker(state, ahead, Math.PI / 2, open);
      fastest = Math.max(fastest, (next.heading - state.heading) / STEP);
      state = next;
    }
    console.log(`90° turn: peak ${fastest.toFixed(2)} rad/s`);
    expect(fastest).toBeGreaterThan(7.5);
    expect(fastest).toBeLessThan(8.5);
  });
  it("starts the turn slowly: the first step of a 90° turn turns less than 3°", () => {
    const state = stepWalker(spawnWalker(0, 0, 0, open), ahead, Math.PI / 2, open);
    expect(state.heading).toBeGreaterThan(0);
    expect(state.heading).toBeLessThan((3 * Math.PI) / 180);
  });
  it("ends the turn softly: the last 10° of a 90° turn take at least 4 steps", () => {
    let state = spawnWalker(0, 0, 0, open);
    let steps = 0;
    const target = Math.PI / 2 - (0.01 * Math.PI) / 180;
    for (let i = 0; i < 120 && state.heading < target; i++) {
      state = stepWalker(state, ahead, Math.PI / 2, open);
      if (state.heading > ((90 - 10) * Math.PI) / 180) steps += 1;
    }
    expect(state.heading).toBeGreaterThanOrEqual(target);
    expect(steps).toBeGreaterThanOrEqual(4);
  });
});

describe("desiredVelocity with analog input (REQ-015)", () => {
  it("scales the speed with a stick deflection below 1", () => {
    const half = desiredVelocity({ forward: 0.5, strafe: 0, run: false }, 0);
    expect(half.x).toBeCloseTo(0, 10);
    expect(half.z).toBeCloseTo(0.7, 10);
    const run = desiredVelocity({ forward: 0, strafe: -0.3, run: true }, 0);
    expect(run.x).toBeCloseTo(1.2, 10);
  });
  it("caps a combined input longer than 1 at full speed", () => {
    const velocity = desiredVelocity({ forward: 2, strafe: 0, run: false }, 0);
    expect(velocity.z).toBeCloseTo(1.4, 10);
  });
});
