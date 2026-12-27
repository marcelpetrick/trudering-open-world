// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: how the school bus drives: the numbers of the design, measured with the real physics.
import { describe, expect, it } from "vitest";
import { bus } from "../../../src/car/busSpec";
import {
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "../../../src/car/physics";
import { redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";

// REQ-090. The game does not offer the bus yet, so its id is no VehicleId: the physics reads none.
const spec = bus as VehicleSpec;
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
/** The slowest and the fastest speed (km/h) in the second minute up a slope: the gears may change. */
const climbing = (slope: number) => {
  const speeds = drive(at(0), gas, { slope })
    .slice(3600)
    .map(({ speed }) => speed * 3.6);
  return [Math.min(...speeds), Math.max(...speeds)] as const;
};

describe("the numbers of the bus", () => {
  it("has an id, a name and a colour of its own, not those of the red car", () => {
    expect(bus.id).toBe("bus");
    expect(bus.name).toBe("School bus");
    expect(bus.drives).toMatch(/^[A-Z].*\.$/u);
    expect(bus.colour).toBe("yellow");
  });

  it("is a 10 m bus of 9 t on two axles, and its driver gets out at the front door", () => {
    expect([bus.length, bus.width, bus.height, bus.mass]).toEqual([10, 2.5, 3, 9000]);
    expect(bus.wheelBase - bus.rearAxleOffset).toBeCloseTo(2.7, 9);
    expect(bus.exit).toEqual({ side: -1, along: 4.35 });
    expect(bus.mass).toBeGreaterThan(redHatchback.mass);
    expect(bus.mass).toBeLessThan(tank.mass);
  });

  it("does not flatten cars, hop at kerbs or drift", () => {
    expect([bus.crushes, bus.kerbHurts, bus.kerbHop, bus.damageShare]).toEqual([
      false,
      false,
      0,
      0.4,
    ]);
    expect(bus.drift).toBeUndefined();
  });
});

describe("driving the bus", () => {
  it("tops out at 80 km/h, and at 10 km/h in reverse", () => {
    expect(last(drive(at(0), gas)).speed * 3.6).toBeCloseTo(80, 1);
    expect(last(drive(at(0), { ...idle, throttle: -1 })).speed * 3.6).toBeCloseTo(-10, 1);
  });

  it("starts slowly: 30 km/h after 4.3 s and 50 km/h after 9.9 s, on grass 6.0 and 14.3 s", () => {
    expect(sprint(30)).toBeCloseTo(4.3, 1);
    expect(sprint(50)).toBeCloseTo(9.9, 1);
    expect(sprint(30, "other")).toBeCloseTo(6, 1);
    expect(sprint(50, "other")).toBeCloseTo(14.3, 1);
  });

  it("brakes gently for its passengers and rolls out a long way", () => {
    const brake = { ...idle, brake: true };
    expect(way(30, brake)).toBeCloseTo(5.8, 0);
    expect(way(50, brake)).toBeCloseTo(16.1, 0);
    expect(way(70, brake)).toBeCloseTo(31.5, 0);
    expect(way(50, idle)).toBeCloseTo(108, -0.5);
  });

  it("turns in a circle of 11.3 m for its middle", () => {
    const crawl = (car: CarState) => ({ ...idle, steer: 1, throttle: car.speed < 1.4 ? 0.2 : 0 });
    const xs = drive(at(5), crawl, { ticks: 3600 })
      .slice(600)
      .map(({ x }) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(11.3, 0);
  });

  it("climbs 10 % at 47 km/h, and 20 % at 13 to 17 km/h in the first two gears", () => {
    const [slow, fast] = climbing(0.1);
    expect(slow).toBeCloseTo(47.4, 0);
    expect(fast).toBeCloseTo(47.4, 0);
    const [slowest, fastest] = climbing(0.2);
    expect(slowest).toBeGreaterThan(13);
    expect(fastest).toBeLessThan(17);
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
      "rearBrakeUse",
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
    for (const key of same) expect([key, bus[key]]).toEqual([key, redHatchback[key]]);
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
