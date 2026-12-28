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
import { redHatchback } from "../../../src/car/spec";

const DEG = Math.PI / 180;
const spec = bicycle;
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
/** Full gas from rest, with the boost for its 5 s and then without it. */
const boosted = (surface: Surface = "carriageway", seconds = 25) => {
  let tick = 0;
  return drive(at(0), () => ({ ...gas, boost: tick++ < 300 }), { surface, ticks: 60 * seconds });
};
const climbing = (slope: number) => last(drive(at(0), gas, { slope })).speed * 3.6;

describe("the numbers of the bicycle", () => {
  it("has an id and a colour of its own, not those of the red car", () => {
    expect(bicycle.id).toBe("bicycle");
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

  it("with the boost: 22 km/h after 1.5 s instead of 7.5 s, and 35 before the 5 s are over (REQ-085)", () => {
    const states = boosted();
    const after = (kmh: number) => states.findIndex(({ speed }) => speed >= kmh / 3.6 - 1e-3) / 60;
    expect(sprint(21.99)).toBeCloseTo(7.45, 1);
    expect(after(15)).toBeCloseTo(0.77, 1);
    expect(after(22)).toBeCloseTo(1.5, 1);
    expect(after(35)).toBeGreaterThan(3.5);
    expect(after(35)).toBeLessThan(5);
    expect(states[300]?.speed).toBeCloseTo(35 / 3.6, 9);
    expect(Math.max(...states.map(({ speed }) => speed))).toBe(35 / 3.6);
  });

  it("is faster than its top speed on grass too, but not as fast as on the street (REQ-085)", () => {
    const kmh = (boosted("other")[300]?.speed ?? NaN) * 3.6;
    expect(kmh).toBeGreaterThan(26);
    expect(kmh).toBeLessThan(33);
  });

  it.each(["carriageway", "other"] as const)(
    "rolls back softly to exactly 22 km/h after the boost on %s, with or without gas (REQ-085)",
    (surface) => {
      const states = boosted(surface).slice(300);
      const falls = states.slice(1).map((car, i) => ((states[i]?.speed ?? NaN) - car.speed) * 60);
      // Slower in each step until it is there, and never by more than 0.5 m/s².
      const there = falls.findIndex((fall) => fall <= 0);
      expect(there / 60).toBeGreaterThan(3);
      expect(there / 60).toBeLessThan(12);
      expect(Math.max(...falls)).toBeLessThan(0.5);
      expect(Math.min(...falls)).toBeGreaterThan(-0.4);
      expect(last(states).speed).toBe(spec.maxSpeed);
      // Above its top speed the rider does not push, so the gas changes nothing there.
      const fast = states[0] as CarState;
      const step = (input: CarInput) => drive(fast, input, { surface, ticks: 1 })[1]?.speed;
      expect(step(gas)).toBe(step(idle));
    },
  );

  it.each(["carriageway", "other"] as const)(
    "holds a full steer at 35 km/h with the boost on %s, also from side to side (REQ-085)",
    (surface) => {
      for (const side of [1, -1]) {
        let tick = 0;
        // 1.5 s to one side, then 1.5 s to the other one: more than the rider needs to turn over.
        const states = drive(
          at(35),
          () => ({ ...gas, boost: true, steer: tick++ < 90 ? side : -side }),
          { surface, ticks: 180 },
        );
        const slips = states.map(({ tyres }) => Math.abs(tyres?.slipAngle ?? 0) / DEG);
        expect(Math.max(...slips)).toBeLessThan(4);
        const yaw = (index: number) => (states[index]?.tyres?.yawRate ?? NaN) * side;
        expect(yaw(90)).toBeGreaterThan(0.4);
        expect(yaw(180)).toBeCloseTo(-yaw(90), 1);
        // Steady at the end of each side: it does not swing.
        expect(yaw(180)).toBeCloseTo(yaw(170), 2);
        expect(Math.min(...states.map(({ speed }) => speed))).toBeGreaterThan(25 / 3.6);
      }
    },
  );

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
