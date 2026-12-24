// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066: how much each axle slides, for the marks, the smoke and the squeal.
import { expect, test } from "vitest";
import type { CarState, TyreState } from "../../../src/car/physics";
import { skidOf, wheelSpots } from "../../../src/car/skid";
import { redHatchback, tank } from "../../../src/car/spec";

const tyres: TyreState = {
  yawRate: 0,
  lateralAccel: 0,
  slipAngle: 0,
  frontSlip: 0,
  rearSlip: 0,
  rearLocked: false,
  roadSteer: 0,
};
const car = (change: Partial<TyreState> = {}, speed = 20): CarState => ({
  x: 10,
  z: 20,
  heading: 0,
  speed,
  steerAngle: 0,
  tyres: { ...tyres, ...change },
});

test("a tyre slides from its peak on, and a locked rear axle slides fully", () => {
  expect(skidOf(car(), redHatchback)).toEqual({ front: 0, rear: 0 });
  expect(skidOf(car({ rearSlip: 0.1, frontSlip: 0.14 }), redHatchback)).toEqual({
    front: 0,
    rear: 0,
  });
  expect(skidOf(car({ rearSlip: -0.25 }), redHatchback).rear).toBeCloseTo(0.5, 9);
  expect(skidOf(car({ frontSlip: 0.29 }), redHatchback).front).toBeCloseTo(0.5, 9);
  expect(skidOf(car({ rearSlip: 2 }), redHatchback).rear).toBe(1);
  expect(skidOf(car({ rearLocked: true }), redHatchback)).toEqual({ front: 0, rear: 1 });
});

test("a slow car, a car in the air, a new one and a tank do not skid", () => {
  const none = { front: 0, rear: 0 };
  expect(skidOf(car({ rearLocked: true }, 2), redHatchback)).toEqual(none);
  expect(skidOf(car({ rearLocked: true }, -20), redHatchback)).toEqual({ front: 0, rear: 1 });
  const flight = { y: 1, climb: 0, above: 1, top: 1, seconds: 0, length: 0 };
  expect(skidOf({ ...car({ rearLocked: true }), flight }, redHatchback)).toEqual(none);
  expect(skidOf({ x: 0, z: 0, heading: 0, speed: 20, steerAngle: 0 }, redHatchback)).toEqual(none);
  expect(skidOf(car({ rearLocked: true }), tank)).toEqual(none);
});

test("the wheels stand at the corners of the wheelbase, the front ones first", () => {
  expect(wheelSpots(car(), redHatchback)).toEqual([
    { x: 10.78, z: 21.3 },
    { x: 9.22, z: 21.3 },
    { x: 10.78, z: 18.7 },
    { x: 9.22, z: 18.7 },
  ]);
  const [left] = wheelSpots({ ...car(), heading: Math.PI / 2 }, redHatchback);
  expect(left?.x).toBeCloseTo(11.3, 9);
  expect(left?.z).toBeCloseTo(19.22, 9);
});
