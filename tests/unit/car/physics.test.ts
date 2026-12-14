// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { CAR_STEP_SECONDS, stepCar } from "../../../src/car/physics";
import { redHatchback } from "../../../src/car/spec";

const parked = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
const idle = { throttle: 0, steer: 0, brake: false, handbrake: false };

test("full throttle reaches the town speed and service braking matches the spec distance", () => {
  let car = parked;
  for (let frame = 0; frame < 60 * 15; frame++) {
    car = stepCar(car, { ...idle, throttle: 1 });
  }
  expect(car.speed / redHatchback.maxSpeed).toBeCloseTo(1, 2);
  const { z, speed } = car;
  for (let frame = 0; frame < 60 * 3; frame++) {
    car = stepCar(car, { ...idle, brake: true });
  }
  expect(car.speed).toBe(0);
  expect((car.z - z) / (speed ** 2 / (2 * redHatchback.brakeDecel))).toBeCloseTo(1, 2);
});

test("low-speed steering follows the bicycle turning radius", () => {
  const spec = { ...redHatchback, drag: 0, rollingResistance: 0 };
  const entry = { ...parked, speed: 2, steerAngle: spec.maxSteerAngle };
  let car = entry;
  for (let frame = 0; frame < 90; frame++) {
    car = stepCar(car, { ...idle, steer: 1 }, spec);
  }
  const radius = spec.wheelBase / Math.tan(car.steerAngle);
  expect(car.x).toBeCloseTo(radius * (1 - Math.cos(car.heading)), 5);
  expect(car.z).toBeCloseTo(radius * Math.sin(car.heading), 5);
  expect(car.heading).toBeCloseTo((90 * CAR_STEP_SECONDS * entry.speed) / radius, 10);
});

test("uses configurable top speeds and clamps controls to their supported ranges", () => {
  const spec = { ...redHatchback, maxSpeed: 6, reverseMaxSpeed: 2 };
  let car = parked;
  for (let frame = 0; frame < 300; frame++) {
    car = stepCar(car, { ...idle, throttle: -2 }, spec);
  }
  expect(car.speed).toBe(-2);
  expect(car.z).toBeLessThan(0);
  for (let frame = 0; frame < 400; frame++) {
    car = stepCar(car, { ...idle, throttle: 2 }, spec);
  }
  expect(car.speed).toBe(6);
  expect(car.x).toBe(0);
  expect(stepCar(parked, { ...idle, steer: 2 })).toEqual(stepCar(parked, { ...idle, steer: 1 }));
});

test("handbrake overrides propulsion and stops reverse travel without overshoot", () => {
  const reversing = { ...parked, speed: -1 };
  const course = { ...idle, throttle: -1, brake: true, handbrake: true };
  const next = stepCar(reversing, course);
  expect(next.speed).toBe(-1 + redHatchback.handbrakeDecel * CAR_STEP_SECONDS);
  expect(next.z).toBeCloseTo(((-1 + next.speed) * CAR_STEP_SECONDS) / 2, 12);
  const stopped = stepCar({ ...parked, speed: -0.02 }, { ...idle, handbrake: true });
  expect(stopped.speed).toBe(0);
  expect(stopped.z).toBeCloseTo(-(0.02 ** 2) / (2 * redHatchback.handbrakeDecel), 12);
  expect(stepCar(parked, course)).toEqual(parked);
});

test("coasting loses speed through drag and rolling resistance", () => {
  const moving = { ...parked, speed: 5 };
  const resistance = redHatchback.rollingResistance + redHatchback.drag * moving.speed ** 2;
  expect(stepCar(moving, idle).speed).toBe(moving.speed - resistance * CAR_STEP_SECONDS);
  expect(stepCar({ ...parked, speed: 0.001 }, idle).speed).toBe(0);
});

test("steering slews at rest, recentres, and respects lateral grip at speed", () => {
  const turn = stepCar(parked, { ...idle, steer: -1 });
  expect(turn.steerAngle).toBe(-redHatchback.steerSpeed * CAR_STEP_SECONDS);
  expect(turn.heading).toBe(0);
  expect(stepCar(turn, idle).steerAngle).toBe(0);
  const entry = { ...parked, speed: redHatchback.maxSpeed, steerAngle: redHatchback.maxSteerAngle };
  const fast = stepCar(entry, { ...idle, throttle: 1, steer: 1 });
  expect(fast.steerAngle).toBeLessThan(redHatchback.maxSteerAngle);
  expect((fast.speed ** 2 * Math.tan(fast.steerAngle)) / redHatchback.wheelBase).toBeCloseTo(
    redHatchback.gripLimit,
    12,
  );
  expect(fast.heading).toBeGreaterThan(0);
});
