// SPDX-License-Identifier: GPL-3.0-or-later
// Changes of gait: start, walk and run, stop, reversal, turn, strafe and a wall. The hips never
// collapse or pop, a lifted foot never jumps, and planted feet stay planted.
import { describe, expect, it } from "vitest";
import { gaitStyle, spawnGait, stepGait } from "../../../src/character/gait";
import { STEP, gaitSwing, type MoveInput, type WalkerWorld } from "../../../src/game/walker";
import {
  IDLE,
  RUN_KEYS,
  WALK_KEYS,
  flat,
  simulate,
  worstSlide,
  type Leg,
  type Sample,
} from "./simulate";

/** Lowest pelvis (m); steady walking and running stay above 0.84 m. */
const LOWEST_PELVIS = 0.75;
/** Largest pelvis change in one 60 Hz step (m); steady motion stays under 10 mm. */
const PELVIS_STEP = 0.015;
/**
 * Largest ankle move in one step (m). A steady swing moves the ankle up to 76 mm
 * walking and 132 mm running.
 */
const WALK_ANKLE_STEP = 0.1;
const RUN_ANKLE_STEP = 0.16;
/** Release times: 21 points from 2 s to 3 s, so every phase of the step cycle is hit. */
const RELEASES = Array.from({ length: 21 }, (_, k) => 2 + k * 0.05);
const RUN_STRAFE: MoveInput = { forward: 0, strafe: 1, run: true };

export interface Gates {
  lowest: number;
  pelvisStep: number;
  ankleStep: number;
  slide: number;
}

/** Worst values of the four gates over the samples. */
export function gates(samples: Sample[]): Gates {
  let lowest = Infinity;
  let pelvisStep = 0;
  let ankleStep = 0;
  let previous: { y: number; sample: Sample } | undefined;
  for (const sample of samples) {
    const y = gaitSwing(sample.state.stride, sample.state.speed).pelvis.y;
    lowest = Math.min(lowest, Number.isNaN(y) ? -Infinity : y);
    if (previous) {
      pelvisStep = Math.max(pelvisStep, Math.abs(y - previous.y));
      for (const i of [0, 1] as const) {
        const a = previous.sample.ankle[i];
        const b = sample.ankle[i];
        const move = b.distanceTo(a);
        ankleStep = Math.max(ankleStep, Number.isNaN(move) ? Infinity : move);
      }
    }
    previous = { y, sample };
  }
  return { lowest, pelvisStep, ankleStep, slide: worstSlide(samples, 0) };
}

function worst(runs: Gates[]): Gates {
  return {
    lowest: Math.min(...runs.map((g) => g.lowest)),
    pelvisStep: Math.max(...runs.map((g) => g.pelvisStep)),
    ankleStep: Math.max(...runs.map((g) => g.ankleStep)),
    slide: Math.max(...runs.map((g) => g.slide)),
  };
}

function check(name: string, found: Gates, ankleLimit: number) {
  console.log(
    `${name}: lowest pelvis ${found.lowest.toFixed(3)} m, pelvis step ${(found.pelvisStep * 1000).toFixed(1)} mm, ` +
      `ankle step ${(found.ankleStep * 1000).toFixed(1)} mm, slide ${(found.slide * 1000).toFixed(1)} mm`,
  );
  expect(found.lowest).toBeGreaterThanOrEqual(LOWEST_PELVIS);
  expect(found.pelvisStep).toBeLessThanOrEqual(PELVIS_STEP);
  expect(found.ankleStep).toBeLessThanOrEqual(ankleLimit);
  expect(found.slide).toBeLessThan(0.03);
}

const sweep = (legs: (release: number) => Leg[], world: WalkerWorld = flat) =>
  worst(RELEASES.map((release) => gates(simulate(legs(release), world).samples)));

// Each sweep simulates 21 runs; with coverage on a loaded machine one sweep can pass 5 s.
describe(
  "changes of gait keep the hips up and the feet steady (21 release times each)",
  { timeout: 30_000 },
  () => {
    it("starts walking from standing", () => {
      const found = gates(
        simulate([
          { input: IDLE, seconds: 0.5 },
          { input: WALK_KEYS, seconds: 2 },
        ]).samples,
      );
      check("standing to walk", found, WALK_ANKLE_STEP);
    });
    it("starts running from standing", () => {
      const found = gates(
        simulate([
          { input: IDLE, seconds: 0.5 },
          { input: RUN_KEYS, seconds: 2 },
        ]).samples,
      );
      check("standing to run", found, RUN_ANKLE_STEP);
    });
    it("speeds up from walking to running", () => {
      const found = sweep((t) => [
        { input: WALK_KEYS, seconds: t },
        { input: RUN_KEYS, seconds: 1.5 },
      ]);
      check("walk to run", found, RUN_ANKLE_STEP);
    });
    it("slows down from running to walking (Shift released)", () => {
      const found = sweep((t) => [
        { input: RUN_KEYS, seconds: t },
        { input: WALK_KEYS, seconds: 1.5 },
      ]);
      check("run to walk", found, RUN_ANKLE_STEP);
    });
    it("stops from walking", () => {
      const found = sweep((t) => [
        { input: WALK_KEYS, seconds: t },
        { input: IDLE, seconds: 1.5 },
      ]);
      check("walk to stop", found, WALK_ANKLE_STEP);
    });
    it("stops from running", () => {
      const found = sweep((t) => [
        { input: RUN_KEYS, seconds: t },
        { input: IDLE, seconds: 1.5 },
      ]);
      check("run to stop", found, RUN_ANKLE_STEP);
    });
    it("turns back 180° while walking", () => {
      const found = sweep((t) => [
        { input: WALK_KEYS, seconds: t },
        { input: WALK_KEYS, seconds: 1.5, yaw: Math.PI },
      ]);
      check("walk, reverse 180°", found, WALK_ANKLE_STEP);
    });
    it("turns back 180° while running", () => {
      const found = sweep((t) => [
        { input: RUN_KEYS, seconds: t },
        { input: RUN_KEYS, seconds: 1.5, yaw: Math.PI },
      ]);
      check("run, reverse 180°", found, RUN_ANKLE_STEP);
    });
    it("turns 90° while running", () => {
      const found = sweep((t) => [
        { input: RUN_KEYS, seconds: t },
        { input: RUN_KEYS, seconds: 1.5, yaw: Math.PI / 2 },
      ]);
      check("run, 90° turn", found, RUN_ANKLE_STEP);
    });
    it("strafes after running ahead", () => {
      const found = sweep((t) => [
        { input: RUN_KEYS, seconds: t },
        { input: RUN_STRAFE, seconds: 1.5 },
      ]);
      check("run, then strafe", found, RUN_ANKLE_STEP);
    });
    it("runs into a wall", () => {
      const found = worst(
        RELEASES.map((t) => {
          // A wall across the path, reached after about t seconds of running.
          const wallZ = 4 * t;
          const wall: WalkerWorld = {
            resolve: (_px, _pz, x, z) => ({ x, z: Math.min(z, wallZ) }),
            heightAt: () => 0,
          };
          return gates(simulate([{ input: RUN_KEYS, seconds: t + 1.5 }], wall).samples);
        }),
      );
      check("run into a wall", found, RUN_ANKLE_STEP);
    });
    it("survives random input: 400 legs of random keys, Shift and camera turns", () => {
      let seed = 7;
      const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const legs: Leg[] = [];
      for (let i = 0; i < 400; i++) {
        const forward = Math.floor(random() * 3) - 1;
        const strafe = Math.floor(random() * 3) - 1;
        const run = random() < 0.5;
        legs.push({
          input: { forward, strafe, run },
          seconds: 0.05 + random() * 0.6,
          yaw: random() * 6.28,
        });
      }
      check("random input", gates(simulate(legs).samples), RUN_ANKLE_STEP);
    });
  },
);

describe("planted feet follow the body", () => {
  const still = { x: 0, z: 0, heading: 0, turnRate: 0 };

  it("keeps a swinging foot airborne as the duty grows", () => {
    const gait = spawnGait();
    gait.move = 1;
    gait.run = 0.5;
    gait.phase = 0.416;
    Object.assign(gait.feet[0], { planted: false, lift: 0.415, roll: 1 });
    const next = stepGait(gait, still, { ...still, z: 1.4 * STEP }, STEP);
    expect(next.phase).toBeLessThan(gaitStyle(next.run).duty);
    expect(next.feet[0].planted).toBe(false);
    expect(next.feet[0].lift).toBe(0.415);
  });

  it("keeps the previous travel direction below the stop speed", () => {
    const gait = spawnGait();
    const slow = stepGait(gait, still, { ...still, z: -0.04 * STEP }, STEP);
    const fast = stepGait(gait, still, { ...still, z: -0.12 * STEP }, STEP);
    expect([slow.dirX, slow.dirZ]).toEqual([0, 1]);
    expect([fast.dirX, fast.dirZ]).toEqual([0, -1]);
  });

  it("aims the airborne foot between its move and stand spots after a stop", () => {
    const gait = spawnGait();
    gait.moving = true;
    gait.move = 0.5;
    gait.phase = 0.6;
    // The target at move 13/30 (REQ-043 stance: duty 0.61, centred 0.1 m behind the hip).
    const aim = { x: 0.10133333333333333, z: 0.21676666666666664, yaw: 0.068 };
    Object.assign(gait.feet[0], { planted: false, lift: 0.56, roll: 1, aim });
    const next = stepGait(gait, still, still, STEP);
    expect(next.moving).toBe(false);
    expect(next.move).toBeCloseTo(13 / 30, 12);
    expect(next.feet[0].aim.x).toBeCloseTo(aim.x, 12);
    expect(next.feet[0].aim.z).toBeCloseTo(aim.z, 12);
    expect(next.feet[0].aim.yaw).toBeCloseTo(aim.yaw, 12);
  });

  it("lifts a planted foot the leg cannot reach after a shove of 0.6 m in one step", () => {
    const gait = stepGait(spawnGait(), still, { ...still, z: 0.6 }, STEP);
    expect(gait.feet.map((foot) => foot.planted)).toEqual([false, false]);
  });
  it("lands the feet turned with the body through a 90° turn while running", () => {
    const { samples } = simulate([
      { input: RUN_KEYS, seconds: 2 },
      { input: RUN_KEYS, seconds: 1.5, yaw: Math.PI / 2 },
    ]);
    let twist = 0;
    for (const { state } of samples) {
      for (const foot of state.stride.feet)
        if (foot.planted) twist = Math.max(twist, Math.abs(foot.yaw));
    }
    console.log(`run, 90° turn: largest planted foot yaw against the body ${twist.toFixed(3)} rad`);
    expect(twist).toBeLessThan(0.25);
  });
});
