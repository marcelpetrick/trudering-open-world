// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066, REQ-067: what the player sees and hears of a slide and of a landing.
import { Group } from "three";
import { expect, test, vi } from "vitest";
import type { CarState } from "../../../src/car/physics";
import { redHatchback } from "../../../src/car/spec";
import { createStunts } from "../../../src/car/stunts";
import type { Particle } from "../../../src/fx/particles";

const gripping = {
  yawRate: 0,
  lateralAccel: 0,
  slipAngle: 0,
  frontSlip: 0,
  rearSlip: 0,
  rearLocked: false,
  roadSteer: 0,
};
const at = (z: number, rearLocked: boolean, slipAngle = 0): CarState => ({
  x: 0,
  z,
  heading: 0,
  speed: 20,
  steerAngle: 0,
  tyres: { ...gripping, rearLocked, slipAngle },
});

function setup(soft = false) {
  const puffs: Particle[] = [];
  const effects = {
    puff: (particle: Particle) => void puffs.push(particle),
    dust: vi.fn(),
    bump: vi.fn(),
  };
  const stunts = createStunts({
    parent: new Group(),
    groundAt: () => 2,
    softAt: () => soft,
    effects,
  });
  const drive = (steps: number, locked: boolean, slipAngle = 0) => {
    for (let i = 0; i < steps; i++) stunts.step(1 / 60, at(i / 3, locked, slipAngle), redHatchback);
  };
  return { stunts, effects, puffs, drive };
}

test("a slide of the tail leaves marks and smoke and is heard; grip leaves nothing", () => {
  const { stunts, puffs, drive } = setup();
  drive(60, false);
  expect([stunts.marks, puffs.length, stunts.slide]).toEqual([0, 0, undefined]);
  drive(60, true, 0.5);
  expect(stunts.marks).toBeGreaterThan(40);
  expect(stunts.slide).toEqual({ slip: 1, speed: 20, soft: false });
  // About 26 puffs a second from each rear wheel, behind the car and along its way.
  expect(puffs.length).toBeGreaterThanOrEqual(50);
  expect(puffs.length).toBeLessThanOrEqual(54);
  for (const { vx, y, z } of puffs) {
    expect(vx).toBeLessThan(0);
    expect(y).toBeCloseTo(2.1, 9);
    expect(z).toBeLessThan(20);
  }
  drive(1, false);
  expect(stunts.slide).toBeUndefined();
  // A new car has no tyre forces yet.
  stunts.step(1 / 60, { x: 0, z: 0, heading: 0, speed: 9, steerAngle: 0 }, redHatchback);
  expect(stunts.slide).toBeUndefined();
});

test("soft ground gives brown dust and a rustle", () => {
  const { stunts, puffs, drive } = setup(true);
  drive(30, true);
  expect(stunts.slide?.soft).toBe(true);
  const [first] = puffs as [Particle];
  expect(first.r).toBeGreaterThan(first.b);
});

test("a landing raises dust under the wheels and shakes the view by its speed", () => {
  const { stunts, effects } = setup();
  const thump = stunts.land(at(0, false), redHatchback, 6);
  expect(effects.dust).toHaveBeenCalledTimes(4);
  expect(effects.dust).toHaveBeenCalledWith({ x: 0.78, y: 2, z: 1.3 }, 6);
  expect(effects.bump).toHaveBeenCalledWith(0.3);
  expect(thump).toBe(1);
  expect(stunts.land(at(0, false), redHatchback, 30)).toBe(1.5);
  expect(effects.bump).toHaveBeenLastCalledWith(0.6);
});

test("a small hop is only a small thump", () => {
  const { stunts, effects } = setup();
  expect(stunts.land(at(0, false), redHatchback, 1.5)).toBeCloseTo(0.25, 9);
  expect(effects.dust).not.toHaveBeenCalled();
  expect(effects.bump).not.toHaveBeenCalled();
});
