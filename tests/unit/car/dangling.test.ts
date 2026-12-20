// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { FULL_HEALTH, stepDamage } from "../../../src/car/damage";
import { createCarModel, groundCarModel, syncCarDamage } from "../../../src/car/model";
import { stepCar, type CarState } from "../../../src/car/physics";
import { redHatchback } from "../../../src/car/spec";
import { bodySway, wheelPose } from "../../../src/car/wheelDamage";

const DEG = Math.PI / 180;

test("A-35 wheel pose: a bent wheel wobbles as before, a dangling one hangs at 12 degrees and swings", () => {
  expect(wheelPose(0, 1.2)).toEqual({ camber: 0, wobble: 0, lift: 0, shift: 0 });
  const bent = wheelPose(1, Math.PI / 2);
  expect(bent.camber).toBe(0);
  expect(bent.wobble).toBeCloseTo(Math.PI / 90, 12);
  expect(bent.lift).toBeCloseTo(0.014, 12);
  expect(bent.shift).toBeCloseTo(0.016, 12);
  expect(wheelPose(2, 0)).toEqual({ camber: 12 * DEG, wobble: 0, lift: 0, shift: 0 });
  expect(wheelPose(2, Math.PI / 2).camber).toBeCloseTo(17 * DEG, 12);
  expect(wheelPose(2, -Math.PI / 2).camber).toBeCloseTo(7 * DEG, 12);
  expect(wheelPose(1.5, 0).camber).toBeCloseTo(6 * DEG, 12);
});

test("A-35 body sway: none while straight or bent, 2 degrees at the wheel pace when dangling", () => {
  expect(bodySway({}, 1)).toEqual({ roll: 0, yaw: 0 });
  expect(bodySway({ frontLeft: 1, rearRight: 1 }, 1)).toEqual({ roll: 0, yaw: 0 });
  const left = bodySway({ frontLeft: 2 }, Math.PI / 2);
  expect(left.roll).toBeCloseTo(-1.5 * DEG + 2 * DEG, 12);
  expect(left.yaw).toBeCloseTo(0, 12);
  const right = bodySway({ rearRight: 2 }, -Math.PI / 2);
  expect(right.roll).toBeCloseTo(1.5 * DEG - 2 * DEG, 12);
  expect(bodySway({ rearRight: 2 }, 0).yaw).toBeCloseTo(1 * DEG, 12);
});

function drive(kmh: number, steer: number, pull: number, ticks = 120) {
  let car: CarState = { x: 0, z: 0, heading: 0, speed: kmh / 3.6, steerAngle: 0 };
  const input = { throttle: 0, brake: false, handbrake: false, steer };
  for (let tick = 0; tick < ticks; tick++) car = stepCar(car, input, redHatchback, 1, pull);
  return car;
}

test("REQ-038 a dangling wheel stays drivable: opposite lock beats its pull up to 40 km/h", () => {
  const pull = 6 * DEG;
  expect(drive(40, 0, pull).heading).toBeGreaterThan(0.3);
  expect(drive(40, -1, pull).heading).toBeLessThan(-0.15);
  expect(drive(20, -1, pull).heading).toBeLessThan(-1);
  expect(drive(40, 0, 0).heading).toBe(0);
  // Above about 42 km/h the grip limit narrows the lock below 6 degrees.
  expect(drive(50, -1, pull, 30).heading).toBeGreaterThan(0);
});

test("A-35 the model hangs a dangling wheel, sways the body, and stands straight after repair", () => {
  const model = createCarModel();
  const pose = { x: 0, z: 0, heading: 0 };
  const hit = { kind: "car", point: [0.9, 1.3], normal: [-1, 0], impactSpeed: 60 / 3.6 } as const;
  const dangling = stepDamage(FULL_HEALTH, hit, 0, hit.kind, pose).state;
  for (const wheel of model.wheels) wheel.rolling.rotation.x = Math.PI / 2;
  const wheel = (name: string) => model.wheels.find((candidate) => candidate.name === name);
  syncCarDamage(model, dangling, 0);
  groundCarModel(model, () => 0);
  expect(wheel("frontLeft")?.steering.rotation.z).toBeCloseTo(17 * DEG, 12);
  expect(wheel("frontLeft")?.rolling.rotation.z).toBeCloseTo(Math.PI / 90, 12);
  expect(wheel("frontRight")?.steering.rotation.z).toBe(0);
  expect(model.body.rotation.z).toBeCloseTo(0.5 * DEG, 12);
  expect(model.body.rotation.y).toBeCloseTo(0, 12);

  const right = { ...hit, point: [-0.9, 1.3], normal: [1, 0] } as const;
  syncCarDamage(model, stepDamage(FULL_HEALTH, right, 0, right.kind, pose).state, 0);
  expect(wheel("frontRight")?.steering.rotation.z).toBeCloseTo(-17 * DEG, 12);
  expect(wheel("frontLeft")?.steering.rotation.z).toBe(0);

  syncCarDamage(model, FULL_HEALTH, 0);
  groundCarModel(model, () => 0);
  expect(model.wheels.map(({ steering }) => steering.rotation.z)).toEqual([0, 0, 0, 0]);
  expect(model.body.rotation.z).toBe(0);
  expect(model.body.rotation.y).toBe(0);
});
