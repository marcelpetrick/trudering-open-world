// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import * as body from "../../../src/car/bodyMotion";
import { restingBody, stepBodyMotion, type BodyMotion } from "../../../src/car/bodyMotion";
import { redHatchback } from "../../../src/car/spec";

const DEG = Math.PI / 180;

function settle(longAccel: number, latAccel: number, seconds: number, dt = 1 / 60): BodyMotion {
  let motion = restingBody;
  for (let time = 0; time < seconds - 1e-9; time += dt) {
    motion = stepBodyMotion(motion, longAccel, latAccel, dt);
  }
  return motion;
}

describe("body pitch and roll spring", () => {
  it("rests level and does not move without time or force", () => {
    expect(restingBody).toEqual({ pitch: 0, pitchRate: 0, roll: 0, rollRate: 0 });
    expect(stepBodyMotion(restingBody, 5, 5, 0)).toBe(restingBody);
    expect(settle(0, 0, 2)).toEqual(restingBody);
  });

  it("lifts the nose when accelerating and dips it when braking", () => {
    expect(settle(3, 0, 2).pitch).toBeCloseTo(3 * 0.006, 3);
    expect(settle(-6, 0, 2).pitch).toBeCloseTo(-6 * 0.006, 3);
    expect(settle(3, 0, 2).roll).toBe(0);
  });

  it("leans the left side up in a left turn and the right side up in a right turn", () => {
    expect(settle(0, 4, 2).roll).toBeCloseTo(4 * 0.008, 3);
    expect(settle(0, -4, 2).roll).toBeCloseTo(-4 * 0.008, 3);
    expect(settle(0, 4, 2).pitch).toBe(0);
  });

  it("settles within 0.1 degrees of a constant target in 1.5 s", () => {
    expect(Math.abs(settle(3, 0, 1.5).pitch - 3 * 0.006)).toBeLessThan(0.1 * DEG);
    expect(Math.abs(settle(0, 4, 1.5).roll - 4 * 0.008)).toBeLessThan(0.1 * DEG);
  });

  it("overshoots a little, as a damped spring does, but not by much", () => {
    let motion = restingBody;
    let peak = 0;
    for (let tick = 0; tick < 120; tick++) {
      motion = stepBodyMotion(motion, 3, 0, 1 / 60);
      peak = Math.max(peak, motion.pitch);
    }
    expect(peak).toBeGreaterThan(3 * 0.006);
    expect(peak).toBeLessThan(3 * 0.006 * 1.15);
  });

  it("limits the angles to 5 degrees of pitch and 7 degrees of roll", () => {
    expect(settle(1000, 0, 4).pitch).toBeCloseTo(5 * DEG, 4);
    expect(settle(-1000, 0, 4).pitch).toBeCloseTo(-5 * DEG, 4);
    expect(settle(0, 1000, 4).roll).toBeCloseTo(7 * DEG, 4);
    expect(settle(0, -1000, 4).roll).toBeCloseTo(-7 * DEG, 4);
  });

  it("drives the spring of a one-tick crash spike towards the angle limit, not beyond it", () => {
    // One 60 Hz spring step moves the angle by (2π · 1.5 Hz / 60 Hz)² of the way to the target.
    const share = ((2 * Math.PI * 1.5) / 60) ** 2;
    const braking = stepBodyMotion(restingBody, -400, 0, 1 / 60);
    expect(braking.pitch).toBeCloseTo(-5 * DEG * share, 12);
    const turning = stepBodyMotion(restingBody, 0, 400, 1 / 60);
    expect(turning.roll).toBeCloseTo(7 * DEG * share, 12);
    // Below the limit the response follows the input: -6 m/s² asks for -0.036 rad.
    expect(stepBodyMotion(restingBody, -6, 0, 1 / 60).pitch).toBeCloseTo(-0.036 * share, 12);
  });

  it("stays stable for a long frame by taking small steps inside it", () => {
    for (const dt of [1 / 60, 5 / 60, 0.25, 1]) {
      const motion = settle(3, 4, 30, dt);
      expect(motion.pitch).toBeCloseTo(3 * 0.006, 3);
      expect(motion.roll).toBeCloseTo(4 * 0.008, 3);
    }
  });
});

it("uses the springs of another vehicle", () => {
  const soft = {
    ...redHatchback.suspension,
    rollPerAccel: 0.02,
    pitchPerAccel: 0.01,
    maxRoll: 0.05,
  };
  let motion = restingBody;
  for (let tick = 0; tick < 240; tick++) motion = stepBodyMotion(motion, 3, 2, 1 / 60, soft);
  expect(motion.pitch).toBeCloseTo(0.03, 4);
  expect(motion.roll).toBeCloseTo(0.04, 4);
  for (let tick = 0; tick < 240; tick++) motion = stepBodyMotion(motion, 0, 9, 1 / 60, soft);
  expect(motion.roll).toBeCloseTo(0.05, 4);
  const slow = { ...soft, frequency: 0.75 };
  const level = { heave: 0, pitch: 0, roll: 0 };
  const start = body.stepGroundMotion(undefined, level, 0);
  // Half the frequency moves a quarter as far on the first tick.
  const quick = body.stepGroundMotion(start, { ...level, heave: 1 }, 1 / 60, soft).heave;
  expect(
    body.stepGroundMotion(start, { ...level, heave: 1 }, 1 / 60, slow).heave / quick,
  ).toBeCloseTo(0.25, 12);
});

it("springs towards a bump and settles back to level after it passes", () => {
  const level = { heave: 0, pitch: 0, roll: 0 };
  const bump = { heave: 0.12, pitch: 0.08, roll: -0.06 };
  expect(body).toHaveProperty("stepGroundMotion");
  const hit = body.stepGroundMotion(undefined, level, 0);
  const rising = body.stepGroundMotion(hit, bump, 1 / 60);
  const fraction = ((2 * Math.PI * 1.5) / 60) ** 2;
  for (const axis of ["heave", "pitch", "roll"] as const) {
    expect(rising[axis]).toBeCloseTo(bump[axis] * fraction, 12);
    expect(body.stepGroundMotion(rising, level, 2)[axis]).toBeCloseTo(0, 5);
  }
  expect(body.stepGroundMotion(rising, bump, 0)).toMatchObject(bump);
});

it("starts level and on its path when a vehicle is in the air before it was on the ground (REQ-067)", () => {
  const path = { y: 3, climb: 2, pitch: 0.1 };
  const { suspension, air } = redHatchback;
  const first = body.stepAirMotion(undefined, path, 0.1, air.droop, suspension);
  // Only the climb of this step is still to come: the body follows its path at 10 per second.
  expect(first.heave).toBeCloseTo(3 + 2 * 0.1 * Math.exp(-1), 12);
  expect(first).toMatchObject({ heaveRate: 2, pitch: 0.1, pitchRate: 0, roll: 0, rollRate: 0 });
});
