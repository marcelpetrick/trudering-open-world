// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-085: what the boost does to each vehicle: five times its acceleration as far as the tyres hold.
import { describe, expect, it } from "vitest";
import {
  CAR_STEP_SECONDS,
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "../../../src/car/physics";
import { buggy, redHatchback, tank, VEHICLES, type VehicleSpec } from "../../../src/car/spec";
import type { RoadSurface } from "../../../src/roads/height";

const gas: CarInput = { throttle: 1, steer: 0, brake: false, handbrake: false };
const boost: CarInput = { ...gas, boost: true };
const parked: CarState = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };

function step(
  car: CarState,
  input: CarInput,
  spec: VehicleSpec,
  on: RoadSurface = "carriageway",
  slope = 0,
) {
  return stepCar(car, input, spec, surfaceTraction(on, spec), 0, surfaceGrip(on, spec), slope);
}
function run(car: CarState, input: CarInput, spec: VehicleSpec, steps: number, on?: RoadSurface) {
  for (let i = 0; i < steps; i++) car = step(car, input, spec, on);
  return car;
}
/** Full gas from rest until it has this speed and pulls again after a shift. */
function at(kmh: number, spec: VehicleSpec, on: RoadSurface) {
  let car = parked;
  for (let i = 0; i < 6000 && (car.speed * 3.6 < kmh || (car.drive?.shiftTime ?? 0) > 0); i++)
    car = step(car, gas, spec, on);
  return car;
}
/** The velocity over the ground: the way of the car, not its nose. */
const velocity = ({ speed, heading, tyres }: CarState) => {
  const way = heading - (tyres?.slipAngle ?? 0);
  return [speed * Math.sin(way), speed * Math.cos(way)] as const;
};
const gain = (car: CarState, input: CarInput, spec: VehicleSpec, on: RoadSurface, slope?: number) =>
  (step(car, input, spec, on, slope).speed - car.speed) / CAR_STEP_SECONDS;

describe("REQ-085 the same vehicle at the same speed, with and without boost", () => {
  it.each([
    ["red car", redHatchback, "carriageway", 30, false],
    ["red car", redHatchback, "carriageway", 140, true],
    ["red car", redHatchback, "other", 30, false],
    ["red car", redHatchback, "other", 100, true],
    ["buggy", buggy, "carriageway", 30, false],
    ["buggy", buggy, "carriageway", 100, true],
    ["buggy", buggy, "other", 30, false],
    ["tank", tank, "carriageway", 30, true],
    ["tank", tank, "other", 30, true],
  ] as const)("$0 on $2 at $3 km/h; the whole factor of five: $4", (_, spec, on, kmh, whole) => {
    const car = at(kmh, spec, on);
    const [normal, boosted] = [gain(car, gas, spec, on), gain(car, boost, spec, on)];
    const limit = spec.tractionLimit * surfaceGrip(on, spec);
    expect(normal).toBeGreaterThan(0.5);
    expect(boosted).toBeCloseTo(whole ? 5 * normal : limit, 6);
    expect(boosted).toBeLessThanOrEqual(limit + 1e-9);
  });

  it("the weight pulls on a slope as before: it is no part of the five times", () => {
    const car = at(140, redHatchback, "carriageway");
    const [flat, uphill] = [0, 0.1].map((slope) =>
      [gas, boost].map((input) => gain(car, input, redHatchback, "carriageway", slope)),
    ) as [number[], number[]];
    expect((flat[1] ?? 0) - (uphill[1] ?? 0)).toBeCloseTo((flat[0] ?? 0) - (uphill[0] ?? 0), 9);
  });

  it("5 s from rest: far ahead, and the gears keep up", () => {
    const after = (spec: VehicleSpec, input: CarInput) => run(parked, input, spec, 300).speed * 3.6;
    expect(after(redHatchback, gas)).toBeLessThan(80);
    expect(after(redHatchback, boost)).toBeGreaterThan(155);
    expect(after(buggy, boost)).toBeGreaterThan(105);
    expect(after(tank, boost)).toBeGreaterThan(55);
  });

  it("no vehicle gets faster than its top speed, only the bicycle: 35 instead of 22 km/h", () => {
    for (const spec of VEHICLES) {
      const top = spec.id === "bicycle" ? 35 / 3.6 : spec.maxSpeed;
      expect(run(parked, boost, spec, 1800).speed, spec.id).toBe(top);
      expect(spec.boostSpeed, spec.id).toBe(spec.id === "bicycle" ? top : undefined);
    }
  });

  it("does nothing without gas, on the brakes and in reverse", () => {
    const car = at(50, redHatchback, "carriageway");
    for (const input of [
      { ...gas, throttle: 0 },
      { ...gas, brake: true },
      { ...gas, handbrake: true },
      { ...gas, throttle: -1 },
    ])
      expect(step(car, { ...input, boost: true }, redHatchback)).toEqual(
        step(car, input, redHatchback),
      );
    expect(run(parked, { ...boost, throttle: -1 }, redHatchback, 60)).toEqual(
      run(parked, { ...gas, throttle: -1 }, redHatchback, 60),
    );
  });

  it("boost: false is the same as no boost at all, also in a turn", () => {
    for (const spec of VEHICLES) {
      const turn = { ...gas, steer: 0.4 };
      expect(run(parked, { ...turn, boost: false }, spec, 400)).toEqual(
        run(parked, turn, spec, 400),
      );
    }
  });
});

describe("REQ-085 the boost in a turn", () => {
  it.each([
    ["red car", redHatchback, "carriageway", 85],
    ["red car", redHatchback, "other", 50],
    ["buggy", buggy, "carriageway", 80],
    ["buggy", buggy, "other", 65],
  ] as const)(
    "$0 on $2: faster than $3 km/h after 1.5 s, and it does not slide",
    (_, spec, on, least) => {
      const start = at(40, spec, on);
      const turned = (input: CarInput) => {
        let car = start;
        let slip = 0;
        let way = 0;
        let force = 0;
        for (let i = 0; i < 90; i++) {
          const next = step(car, { ...input, steer: 0.3 }, spec, on);
          slip = Math.max(slip, Math.abs(next.tyres?.slipAngle ?? 0));
          way += Math.hypot(next.x - car.x, next.z - car.z);
          const [[ax, az], [bx, bz]] = [velocity(car), velocity(next)];
          force = Math.max(force, Math.hypot(bx - ax, bz - az) / CAR_STEP_SECONDS);
          car = next;
        }
        const curve = (car.heading - start.heading) / way;
        return { car, slip: (slip * 180) / Math.PI, curve, force };
      };
      const [normal, boosted] = [turned(gas), turned(boost)];
      expect(boosted.car.speed).toBeGreaterThan(normal.car.speed);
      expect(boosted.car.speed * 3.6).toBeGreaterThan(least);
      expect(boosted.slip).toBeLessThan(3);
      // It still turns, but the arc is wider than without boost.
      expect(boosted.curve).toBeLessThan(0.8 * normal.curve);
      expect(boosted.curve).toBeGreaterThan(0.3 * normal.curve);
      // Drive and side force together stay within what the tyres hold; the boost uses nearly all.
      const limit = spec.tractionLimit * surfaceGrip(on, spec);
      expect(boosted.force).toBeLessThan(1.01 * limit);
      expect(boosted.force).toBeGreaterThan(0.95 * limit);
    },
  );
});

describe("REQ-085 the boost in a drift (REQ-066)", () => {
  /** Light steering, 1 s of the handbrake, then gas and steering against the slide for 2.5 s. */
  const drift = (
    spec: VehicleSpec,
    on: RoadSurface,
    kmh: number,
    steer: number,
    boosts: boolean,
  ) => {
    let car: CarState = { ...parked, speed: kmh / 3.6 };
    for (let i = 0; i < 20; i++) car = step(car, { ...gas, throttle: 0.5, steer: 0.3 }, spec, on);
    const pull: CarInput = { ...gas, throttle: 0, steer: 0.3, handbrake: true };
    for (let i = 0; i < 60; i++) car = step(car, pull, spec, on);
    let held = 0;
    for (let i = 0; i < 150; i++) {
      car = step(car, { ...gas, steer, boost: boosts }, spec, on);
      if (car.tyres?.loose === 1) held += 1;
    }
    return { held, speed: car.speed };
  };

  it.each([
    ["red car", redHatchback, "carriageway"],
    ["red car", redHatchback, "other"],
    ["buggy", buggy, "carriageway"],
    ["buggy", buggy, "other"],
  ] as const)("$0 on $2: the slide holds as without it, and it is never slower", (_, spec, on) => {
    for (const kmh of [60, 90])
      for (const steer of [-0.3, -0.5, -0.8, -1]) {
        const [normal, boosted] = [false, true].map((boosts) =>
          drift(spec, on, kmh, steer, boosts),
        );
        const name = `${kmh} km/h, steering ${steer}`;
        expect(normal?.held, name).toBe(150);
        expect(boosted?.held, name).toBe(150);
        expect(boosted?.speed, name).toBeGreaterThanOrEqual(normal?.speed ?? NaN);
        // In a slow slide the engine alone uses all the grip that is left.
        if (kmh === 90) expect(boosted?.speed, name).toBeGreaterThan(normal?.speed ?? NaN);
      }
  });
});
