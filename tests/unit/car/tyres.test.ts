// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import * as physics from "../../../src/car/physics";
import { redHatchback } from "../../../src/car/spec";
import { driftAngle, wheelPull } from "../../../src/car/wheelDamage";
import { CLEAN_WEAR, FULL_HEALTH } from "../../../src/car/damage";

const rolling = { x: 0, z: 0, heading: 0, steerAngle: 0, speed: 60 / 3.6 };
const idle = { throttle: 0, brake: false, handbrake: false, steer: 0 };

function drive(car: physics.CarState, ticks: number, input: physics.CarInput, pull = 0, grip = 1) {
  for (let tick = 0; tick < ticks; tick++) {
    car = physics.stepCar(car, input, redHatchback, 1, pull, grip);
  }
  return car;
}

test("the tyre builds side force, peaks, and retains sliding grip in both directions", () => {
  expect(physics).toHaveProperty("tyreForce");
  expect(physics.tyreForce(0, 0.1, 1000)).toBe(0);
  expect(physics.tyreForce(0.05, 0.1, 1000)).toBeCloseTo(750, 10);
  expect(physics.tyreForce(-0.1, 0.1, 1000)).toBe(-1000);
  expect(physics.tyreForce(0.4, 0.1, 1000)).toBeCloseTo(800, 10);
});

test("at 60 km/h a locked rear starts a drift that opposite steer catches", () => {
  const turn = { ...idle, steer: 1 };
  const gripped = drive(rolling, 30, turn);
  const sliding = drive(rolling, 30, { ...turn, handbrake: true });
  expect(sliding.heading).toBeGreaterThan(gripped.heading + 0.09);
  expect(sliding.tyres?.rearLocked).toBe(true);
  expect(driftAngle(rolling)).toBe(0);
  expect(driftAngle(sliding)).toBeGreaterThan(0.15);
  expect(sliding.tyres?.yawRate).toBeGreaterThan(0.7);
  const caught = drive(sliding, 20, { ...idle, steer: -1 });
  // Opposite steering stops the turn in a third of a second; the tail is in line after 0.75 s.
  expect(caught.tyres?.yawRate).toBeLessThan(0.1);
  // D is still held, so the car then turns to the other side: at first gently, and never faster
  // than 1.2 rad/s. That is a bend, not a swing of the tail.
  expect(caught.tyres?.yawRate).toBeGreaterThan(-0.5);
  for (let ticks = 21; ticks <= 90; ticks++) {
    const { tyres } = drive(sliding, ticks, { ...idle, steer: -1 });
    expect(tyres?.yawRate).toBeGreaterThan(-1.2);
  }
  expect(Math.abs(driftAngle(drive(sliding, 45, { ...idle, steer: -1 })))).toBeLessThan(0.08);
  const mirrored = drive(rolling, 30, { ...turn, steer: -1, handbrake: true });
  expect(driftAngle(mirrored)).toBe(-driftAngle(sliding));
  expect(mirrored.heading).toBe(-sliding.heading);
  expect(caught.tyres?.rearLocked).toBe(false);
  expect(Math.abs(drive(caught, 120, idle).tyres?.slipAngle ?? 1)).toBeLessThan(0.05);
});

test("the car understeers on fast entry and has half the cornering force off asphalt", () => {
  const entry = { ...rolling, speed: 100 / 3.6 };
  const turn = { ...idle, steer: 1 };
  const asphalt = drive(entry, 60, turn);
  const offRoad = drive(entry, 60, turn, 0, 0.5);
  expect(asphalt.tyres?.frontSlip).toBeGreaterThan(redHatchback.frontPeakSlip);
  expect(asphalt.tyres?.rearSlip).toBeLessThan(redHatchback.rearPeakSlip);
  expect(asphalt.heading).toBeGreaterThan(offRoad.heading);
  const share = (offRoad.tyres?.lateralAccel ?? NaN) / (asphalt.tyres?.lateralAccel ?? NaN);
  expect(share).toBeGreaterThan(0.35);
  expect(share).toBeLessThan(0.55);
});

test.each([30, 60, 100, 150])("a dangling wheel can be steered straight at %i km/h", (kmh) => {
  const pull = wheelPull({ ...FULL_HEALTH, wear: { ...CLEAN_WEAR, wheels: { frontLeft: 2 } } });
  const entry = { ...rolling, speed: kmh / 3.6 };
  expect(drive(entry, 75, idle, pull).heading).toBeGreaterThan(0.08);
  // Opposite lock must cross zero yaw, so a held input between the two can cancel the pull.
  expect(drive(entry, 75, { ...idle, steer: -1 }, pull).heading).toBeLessThan(-0.04);
  const steer = -pull / redHatchback.maxSteerAngle;
  const straight = drive({ ...entry, steerAngle: -pull }, 75, { ...idle, steer }, pull);
  expect(straight.heading).toBe(0);
  expect(straight.x).toBe(0);
  expect(straight.z).toBeGreaterThan(9);
});
