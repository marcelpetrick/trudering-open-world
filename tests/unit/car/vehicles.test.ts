// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-056, REQ-058, A-58: how the vehicles drive (table in docs/tech.md).
import { describe, expect, test } from "vitest";
import {
  gradeForce,
  stepCar,
  surfaceGrip,
  surfaceTraction,
  type CarInput,
  type CarState,
} from "../../../src/car/physics";
import { bicycle } from "../../../src/car/bicycleSpec";
import { bus } from "../../../src/car/busSpec";
import {
  buggy,
  redHatchback,
  tank,
  VEHICLES,
  vehicleSpec,
  type VehicleSpec,
} from "../../../src/car/spec";

const G = 9.81;
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const gas: CarInput = { ...idle, throttle: 1 };
const at = (kmh: number): CarState => ({
  x: 0,
  z: 0,
  heading: 0,
  speed: kmh / 3.6,
  steerAngle: 0,
});
type Surface = "carriageway" | "other";

function drive(
  spec: VehicleSpec,
  start: CarState,
  ticks: number,
  input: CarInput | ((car: CarState) => CarInput),
  surface: Surface = "carriageway",
  slope = 0,
): CarState[] {
  const states = [start];
  let car = start;
  for (let tick = 0; tick < ticks; tick++) {
    const now = typeof input === "function" ? input(car) : input;
    const traction = surfaceTraction(surface, spec);
    car = stepCar(car, now, spec, traction, 0, surfaceGrip(surface, spec), slope);
    states.push(car);
  }
  return states;
}
const last = (states: readonly CarState[]) => states.at(-1) as CarState;
const topSpeed = (spec: VehicleSpec, surface: Surface = "carriageway") =>
  last(drive(spec, at(0), 60 * 120, gas, surface)).speed * 3.6;
/** Seconds from rest to 50 km/h. */
const sprint = (spec: VehicleSpec, surface: Surface) =>
  drive(spec, at(0), 60 * 60, gas, surface).findIndex(({ speed }) => speed >= 50 / 3.6) / 60;
/** The steepest slope in % that the vehicle climbs from rest: it has moved after 5 s. */
function climb(spec: VehicleSpec, surface: Surface): number {
  let steepest = 0;
  for (let percent = 1; percent <= 120; percent++) {
    if (last(drive(spec, at(0), 300, gas, surface, percent / 100)).z > 1) steepest = percent;
  }
  return steepest;
}
/** Diameter in m of the circle of the vehicle's centre at walking pace and full lock. */
function turningCircle(spec: VehicleSpec): number {
  const slow = (car: CarState): CarInput => ({
    ...idle,
    steer: 1,
    throttle: car.speed < 1.4 ? 0.2 : 0,
  });
  const states = drive(spec, at(5), 60 * 60, slow);
  const [a, b] = [states.at(-61) as CarState, last(states)];
  return (
    (2 * Math.hypot(b.x - a.x, b.z - a.z)) /
    2 /
    Math.sin(Math.min(Math.PI / 2, (b.heading - a.heading) / 2))
  );
}

describe("the five vehicles", () => {
  test("are the red car, the buggy, the tank, the bus and the bicycle, each with its numbers", () => {
    expect(VEHICLES.map(({ id }) => id)).toEqual(["hatchback", "buggy", "tank", "bus", "bicycle"]);
    expect(VEHICLES).toEqual([redHatchback, buggy, tank, bus, bicycle]);
    expect(vehicleSpec("bus")).toBe(bus);
    expect(vehicleSpec("bicycle")).toBe(bicycle);
    expect(vehicleSpec("buggy")).toBe(buggy);
    expect(vehicleSpec("tank")).toBe(tank);
    // An unknown name (an old or a broken stored choice) gives the red car.
    expect(vehicleSpec("tractor")).toBe(redHatchback);
    for (const { rearPeakSlip, frontPeakSlip, frontGrip } of VEHICLES) {
      expect(rearPeakSlip).toBeLessThan(frontPeakSlip);
      expect(frontGrip).toBeLessThan(1);
    }
  });

  test("have the size and mass of the real thing", () => {
    expect(buggy.length).toBeLessThan(redHatchback.length);
    expect(buggy.mass).toBeLessThan(900);
    // A modern main battle tank: about 60 t, hull 7.7 m by 3.7 m.
    expect(tank.length).toBeGreaterThan(7);
    expect(tank.width).toBeGreaterThan(3.5);
    expect(tank.mass).toBeGreaterThan(50000);
  });

  test("differ in top speed: 200, about 110 and about 60 km/h", () => {
    expect(topSpeed(redHatchback)).toBeCloseTo(200, 0);
    expect(topSpeed(buggy)).toBeGreaterThan(105);
    expect(topSpeed(buggy)).toBeLessThan(112);
    expect(topSpeed(tank)).toBeGreaterThan(57);
    expect(topSpeed(tank)).toBeLessThan(61);
  });

  test("differ from 0 to 50 km/h: the buggy wins on grass, the tank is slow to start", () => {
    expect(sprint(redHatchback, "carriageway")).toBeLessThan(4);
    expect(sprint(buggy, "carriageway")).toBeLessThan(4);
    expect(sprint(tank, "carriageway")).toBeGreaterThan(10);
    expect(sprint(tank, "carriageway")).toBeLessThan(18);
    expect(sprint(buggy, "other")).toBeLessThan(0.7 * sprint(redHatchback, "other"));
    // Tracks hardly care about the ground.
    expect(sprint(tank, "other")).toBeLessThan(1.4 * sprint(tank, "carriageway"));
  });

  test("the buggy is ahead of the red car on grass for the first 20 s", () => {
    const red = drive(redHatchback, at(0), 1200, gas, "other");
    const off = drive(buggy, at(0), 1200, gas, "other");
    expect(off.slice(30).every(({ z }, i) => z > (red[i + 30] as CarState).z)).toBe(true);
  });

  test("the buggy holds a bend on grass faster than the red car, but not on asphalt", () => {
    const side = (spec: VehicleSpec, surface: Surface) =>
      spec.gripLimit * surfaceGrip(surface, spec);
    expect(side(buggy, "other")).toBeGreaterThan(1.3 * side(redHatchback, "other"));
    expect(side(buggy, "carriageway")).toBeLessThan(side(redHatchback, "carriageway"));
  });

  test("climb: the buggy goes up slopes on grass where the red car stands", () => {
    expect(climb(redHatchback, "other")).toBeLessThan(25);
    expect(climb(buggy, "other")).toBeGreaterThan(45);
    expect(climb(tank, "other")).toBeGreaterThan(45);
  });

  test("turning circle: the buggy turns tighter than the red car", () => {
    expect(turningCircle(redHatchback)).toBeGreaterThan(8);
    expect(turningCircle(buggy)).toBeLessThan(turningCircle(redHatchback));
  });

  test("no pedal and no wheel gives a number that is not finite", () => {
    for (const spec of VEHICLES) {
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
    }
  });
});

describe("slopes", () => {
  test("a street slope up to 4 % is not felt, so the red car drives as before", () => {
    expect(gradeForce(0.04)).toBe(0);
    expect(gradeForce(-0.04)).toBe(0);
    for (const slope of [0.02, -0.04]) {
      expect(last(drive(redHatchback, at(0), 300, gas, "carriageway", slope))).toEqual(
        last(drive(redHatchback, at(0), 300, gas)),
      );
    }
  });

  test("from 8 % the whole weight pulls, and it fades in between", () => {
    expect(gradeForce(0.08)).toBeCloseTo((G * 0.08) / Math.hypot(1, 0.08), 9);
    expect(gradeForce(-0.5)).toBeCloseTo((-G * 0.5) / Math.hypot(1, 0.5), 9);
    expect(gradeForce(0.06)).toBeCloseTo((0.5 * G * 0.06) / Math.hypot(1, 0.06), 9);
  });

  test("a car that cannot climb stands; it never rolls back", () => {
    for (const spec of VEHICLES) {
      const start = drive(spec, at(15), 1200, gas, "other", 1.1);
      expect(Math.min(...start.map(({ speed }) => speed))).toBe(0);
      expect(last(start).speed).toBe(0);
      expect(last(drive(spec, at(0), 60, idle, "other", -0.5))).toMatchObject({ z: 0, speed: 0 });
    }
  });

  test("downhill a rolling car gets faster, and in reverse the slope counts the other way", () => {
    expect(last(drive(buggy, at(10), 120, idle, "other", -0.4)).speed).toBeGreaterThan(20 / 3.6);
    const back = { ...idle, throttle: -1 };
    const uphill = last(drive(redHatchback, at(0), 60, back, "carriageway", -0.2)).z;
    const downhill = last(drive(redHatchback, at(0), 60, back, "carriageway", 0.2)).z;
    expect(uphill).toBeLessThan(0);
    expect(downhill).toBeLessThan(uphill);
  });
});

describe("the tank on its tracks", () => {
  const steer: CarInput = { ...idle, steer: 1 };

  test("turns on the spot, to both sides, and stops turning without a wheel", () => {
    const states = drive(tank, at(0), 600, steer);
    const end = last(states);
    expect(Math.hypot(end.x, end.z)).toBe(0);
    expect(end.speed).toBe(0);
    // Once round in 8 to 12 s.
    expect(end.heading).toBeGreaterThan((10 / 12) * 2 * Math.PI);
    expect(end.heading).toBeLessThan((10 / 8) * 2 * Math.PI);
    expect(last(drive(tank, at(0), 600, { ...idle, steer: -1 })).heading).toBeCloseTo(
      -end.heading,
      12,
    );
    const stopped = drive(tank, end, 90, idle);
    expect(last(stopped).tyres?.yawRate).toBe(0);
    expect(last(stopped).heading).toBe((stopped.at(-2) as CarState).heading);
    // Wheels need a rolling car: the others stand still.
    for (const spec of [redHatchback, buggy])
      expect(last(drive(spec, at(0), 60, steer)).heading).toBe(0);
  });

  test("the engine works for the turn, and the handbrake holds the hull", () => {
    const turning = last(drive(tank, at(0), 60, steer));
    expect(turning.drive?.rpm).toBeGreaterThan(1.3 * tank.idleRpm);
    expect(last(drive(tank, at(0), 60, { ...steer, handbrake: true })).heading).toBe(0);
  });

  test("turns wider the faster it is, loses speed in the turn and never slides", () => {
    const rate = (kmh: number) => {
      const hold = (car: CarState): CarInput => ({
        ...steer,
        throttle: car.speed < kmh / 3.6 ? 1 : 0,
      });
      return last(drive(tank, at(kmh), 120, hold)).tyres?.yawRate ?? 0;
    };
    expect(rate(10)).toBeGreaterThan(rate(30));
    expect(rate(30)).toBeGreaterThan(rate(55));
    expect(rate(55)).toBeGreaterThan(0.1);
    const straight = last(drive(tank, at(40), 60, idle));
    const bend = last(drive(tank, at(40), 60, steer));
    expect(bend.speed).toBeLessThan(straight.speed - 0.3);
    expect(bend.tyres).toMatchObject({ slipAngle: 0, frontSlip: 0, rearSlip: 0 });
    expect(bend.tyres?.lateralAccel).toBeCloseTo(bend.speed * (bend.tyres?.yawRate ?? 0), 6);
  });

  test("the hull turns to the steered side in reverse too", () => {
    const back = last(drive(tank, at(0), 180, { ...steer, throttle: -1 }));
    expect(back.speed).toBeLessThan(-1);
    expect(back.heading).toBeGreaterThan(0.5);
  });
});
