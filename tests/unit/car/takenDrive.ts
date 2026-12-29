// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-098: measures how a vehicle drives, with the real physics in steps of 1/60 s on flat ground. */
import {
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "../../../src/car/physics";
import type { VehicleSpec } from "../../../src/car/spec";
import type { RoadSurface } from "../../../src/roads/height";

const STEP = 1 / 60;
const GRAVITY = 9.81;
const input = (over: Partial<CarInput> = {}): CarInput => ({
  ...{ throttle: 0, steer: 0, brake: false, handbrake: false },
  ...over,
});
const at = (speed: number): CarState => ({ x: 0, z: 0, heading: 0, speed, steerAngle: 0 });

function drive(spec: VehicleSpec, surface: RoadSurface = "carriageway") {
  const [drives, grips] = [surfaceTraction(surface, spec), surfaceGrip(surface, spec)];
  return (car: CarState, keys: CarInput) => stepCar(car, keys, spec, drives, 0, grips);
}

/** Seconds from rest to a speed (km/h); Infinity when it takes longer than two minutes. */
export function sprint(spec: VehicleSpec, kmh: number, surface?: RoadSurface): number {
  const step = drive(spec, surface);
  let car = at(0);
  for (let i = 1; i <= 7200; i++) {
    car = step(car, input({ throttle: 1 }));
    if (car.speed * 3.6 >= kmh) return i * STEP;
  }
  return Infinity;
}

/** The speed (km/h) after two minutes at full gas. */
export function topSpeed(spec: VehicleSpec): number {
  const step = drive(spec);
  let car = at(0);
  for (let i = 0; i < 7200; i++) car = step(car, input({ throttle: 1 }));
  return car.speed * 3.6;
}

/** Metres from 100 km/h to rest. */
export function braking(spec: VehicleSpec): number {
  const step = drive(spec);
  let car = at(100 / 3.6);
  while (car.speed > 0.05) car = step(car, input({ brake: true }));
  return Math.hypot(car.x, car.z);
}

/** The side acceleration (g) in a circle at full lock at this speed, which the gas holds. */
export function cornering(spec: VehicleSpec, kmh: number, surface?: RoadSurface): number {
  const step = drive(spec, surface);
  let car = at(kmh / 3.6);
  let turned = 0;
  let way = 0;
  for (let i = 0; i < 300; i++) {
    const next = step(car, input({ steer: 1, throttle: car.speed * 3.6 < kmh ? 0.6 : 0 }));
    if (i >= 180) {
      turned += Math.abs(next.heading - car.heading);
      way += Math.hypot(next.x - car.x, next.z - car.z);
    }
    car = next;
  }
  const seconds = 120 * STEP;
  return ((turned / seconds) * (way / seconds)) / GRAVITY;
}

/**
 * Full steering for 1 s, on the handbrake or not, then nobody touches the wheel for 24 s. The result
 * is what the car turns by itself (degrees): the most from there on, and the rest after 2 s.
 */
export function leftAlone(
  spec: VehicleSpec,
  kmh: number,
  { handbrake = false, throttle = 0, surface }: Partial<CarInput> & { surface?: RoadSurface } = {},
) {
  const step = drive(spec, surface);
  let car = at(Math.min(spec.maxSpeed, kmh / 3.6));
  for (let i = 0; i < 60; i++) car = step(car, input({ steer: 1, handbrake }));
  const released = car.heading;
  let later = NaN;
  let most = 0;
  for (let i = 1; i <= 1440; i++) {
    car = step(car, input({ throttle }));
    if (i === 120) later = car.heading;
    most = Math.max(most, Math.abs(car.heading - released));
  }
  const degrees = 180 / Math.PI;
  return { most: most * degrees, rest: Math.abs(car.heading - later) * degrees };
}

/** Tapping A and D at a speed, as at the keyboard: the largest slip angle (degrees), and the end. */
export function laneChange(spec: VehicleSpec, kmh: number) {
  const step = drive(spec);
  let car = at(kmh / 3.6);
  let slip = 0;
  for (let i = 0; i < 360; i++) {
    const steer = i < 24 ? 1 : i < 60 ? 0 : i < 84 ? -1 : 0;
    car = step(car, input({ steer, throttle: 1 }));
    slip = Math.max(slip, Math.abs(car.tyres?.slipAngle ?? 0));
  }
  const heading = Math.abs(car.heading) * (180 / Math.PI);
  return { slip: slip * (180 / Math.PI), heading, kmh: car.speed * 3.6 };
}
