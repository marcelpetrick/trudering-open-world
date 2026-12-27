// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-093: how the kids' bicycle drives: the numbers of the design, measured with the real physics.
import { describe, expect, it } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import {
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "../../../src/car/physics";
import { redHatchback, type VehicleSpec } from "../../../src/car/spec";

// REQ-093. The game does not offer the bicycle yet, so its id is no VehicleId: the physics reads none.
const spec = bicycle as VehicleSpec;
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const gas: CarInput = { ...idle, throttle: 1 };
const at = (kmh: number): CarState => ({
  ...{ x: 0, z: 0, heading: 0, steerAngle: 0 },
  speed: kmh / 3.6,
});
type Surface = "carriageway" | "other";
interface Drive {
  readonly surface?: Surface;
  readonly slope?: number;
  readonly done?: (car: CarState) => boolean;
  readonly ticks?: number;
}

/** Every state of a drive with one input, until `done` or for two minutes. */
function drive(
  start: CarState,
  input: CarInput | ((car: CarState) => CarInput),
  { surface = "carriageway", slope = 0, done, ticks = 7200 }: Drive = {},
): CarState[] {
  const states = [start];
  for (let car = start; states.length <= ticks && !done?.(car); states.push(car)) {
    const now = typeof input === "function" ? input(car) : input;
    const traction = surfaceTraction(surface, spec);
    car = stepCar(car, now, spec, traction, 0, surfaceGrip(surface, spec), slope);
  }
  return states;
}
const last = (states: readonly CarState[]) => states.at(-1) as CarState;
/** Seconds from rest to this speed in km/h. */
const sprint = (kmh: number, surface: Surface = "carriageway") =>
  (drive(at(0), gas, { surface, done: ({ speed }) => speed >= kmh / 3.6 }).length - 1) / 60;
/** Metres until it stands. */
const way = (kmh: number, input: CarInput) =>
  last(drive(at(kmh), input, { done: ({ speed }) => speed === 0 })).z;
const climbing = (slope: number) => last(drive(at(0), gas, { slope })).speed * 3.6;

describe("the numbers of the bicycle", () => {
  it("has an id, a name and a colour of its own, not those of the red car", () => {
    expect(bicycle.id).toBe("bicycle");
    expect(bicycle.name).toBe("Kids’ bicycle");
    expect(bicycle.drives).toMatch(/^[A-Z].*\.$/u);
    expect(bicycle.colour).toBe("turquoise");
  });

  it("is small, light and in one track, with the axles 0.46 m from its middle", () => {
    expect([bicycle.length, bicycle.width, bicycle.height]).toEqual([1.5, 0.56, 1]);
    expect([bicycle.track, bicycle.rearAxleOffset, bicycle.wheelBase]).toEqual([0, 0.46, 0.92]);
    expect(bicycle.wheelRadius).toBe(0.25);
    expect(bicycle.mass).toBeLessThan(redHatchback.mass / 10);
  });

  it("is soft: it takes no damage and presses nothing flat", () => {
    expect([bicycle.soft, bicycle.damageShare, bicycle.crushes, bicycle.kerbHurts]).toEqual([
      true,
      0,
      false,
      false,
    ]);
    expect(bicycle.drift).toBeUndefined();
  });
});

describe("riding the bicycle", () => {
  it("tops out at 22 km/h with 97 turns of the crank a minute, and at 4 km/h backwards", () => {
    const { speed, drive: gears } = last(drive(at(0), gas));
    expect(speed * 3.6).toBeCloseTo(22, 1);
    expect(gears?.rpm).toBeCloseTo((22 / 3.6 / 0.25) * 0.42 * (30 / Math.PI), 0);
    expect(last(drive(at(0), { ...idle, throttle: -1 })).speed * 3.6).toBeCloseTo(-4, 1);
  });

  it("starts as a child pedals: 10 km/h after 2.3 s, 20 after 6.0 s, on grass 3.2 and 8.7 s", () => {
    expect(sprint(10)).toBeCloseTo(2.3, 1);
    expect(sprint(20)).toBeCloseTo(6, 1);
    expect(sprint(10, "other")).toBeCloseTo(3.2, 1);
    expect(sprint(20, "other")).toBeCloseTo(8.7, 1);
  });

  it("stops within 4 m, and rolls 96 m without pedalling", () => {
    const brake = { ...idle, brake: true };
    expect(way(10, brake)).toBeCloseTo(1, 0);
    expect(way(20, brake)).toBeCloseTo(3.9, 0);
    expect(way(20, idle)).toBeCloseTo(96, -0.5);
  });

  it("turns in a circle of 2.4 m", () => {
    const crawl = (car: CarState) => ({ ...idle, steer: 1, throttle: car.speed < 1.4 ? 0.2 : 0 });
    const xs = drive(at(5), crawl, { ticks: 3600 })
      .slice(600)
      .map(({ x }) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2.4, 0);
  });

  it("climbs 8 % at 15.7 km/h and 12 % at 8 km/h; at 15 % it stands", () => {
    expect(climbing(0.08)).toBeCloseTo(15.7, 0);
    expect(climbing(0.12)).toBeCloseTo(8, 0);
    expect(climbing(0.15)).toBe(0);
  });

  it("stands where it cannot climb, and never rolls back", () => {
    const up = drive(at(15), gas, { surface: "other", slope: 1.1, ticks: 1200 });
    expect(Math.min(...up.map(({ speed }) => speed))).toBe(0);
    expect(last(up).speed).toBe(0);
    expect(last(drive(at(0), idle, { surface: "other", slope: -0.5, ticks: 60 }))).toMatchObject({
      ...{ z: 0, speed: 0 },
    });
  });

  it("has the tyres and the steering of the red car where nothing else is named", () => {
    // busSpec.ts and bicycleSpec.ts write these numbers out, because they load before the red car.
    const same = [
      "suspension",
      "frontGrip",
      "slidingGrip",
      "frontPeakSlip",
      "rearPeakSlip",
      "steerReserve",
      "steerEase",
      "steerSettle",
      "steerSlip",
      "counterSteer",
      "slideFree",
      "stability",
    ] as const;
    for (const key of same) expect([key, bicycle[key]]).toEqual([key, redHatchback[key]]);
  });

  it("stays finite with broken inputs", () => {
    let car = at(20);
    for (let tick = 0; tick < 600; tick++) {
      const input = {
        throttle: [NaN, 1, -1][tick % 3] as number,
        steer: [1, -1, NaN][(tick >> 4) % 3] as number,
        brake: tick % 50 === 0,
        handbrake: tick % 70 === 0,
      };
      car = stepCar(car, input, spec, 1, 0, 1, Math.sin(tick / 40));
      for (const value of Object.values({ ...car, ...car.tyres, ...car.drive }))
        if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
    }
  });
});
