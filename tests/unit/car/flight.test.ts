// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: over a crest or a ramp at speed the car leaves the ground, flies and lands.
import { describe, expect, test } from "vitest";
import { flyStep, leaveGround, type GroundAt } from "../../../src/car/flight";
import { stepCar, type CarInput, type CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";

const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const at = (kmh: number, z = 0): CarState => ({
  x: 0,
  z,
  heading: 0,
  speed: kmh / 3.6,
  steerAngle: 0,
});
/** A ramp of 20 % that ends in a drop of 1 m at z = 5. */
const ramp: GroundAt = (_, z) => (z > 0 && z <= 5 ? z / 5 : 0);
const road = (groundAt: GroundAt) => ({ groundAt, surfaceAt: () => "carriageway" as const });
const open = createCarCollisionGrid([]);

/** Drives in the session and returns each car and all events. */
function drive(
  start: CarState,
  ticks: number,
  groundAt: GroundAt,
  input: Partial<CarInput> = {},
  spec: VehicleSpec = redHatchback,
) {
  const spawn = { x: 0, z: 0, heading: 0 };
  let session = { ...newCarSession(spawn), car: start };
  const cars: CarState[] = [];
  const events = [];
  for (let tick = 0; tick < ticks; tick++) {
    const step = stepCarSession(session, { ...idle, ...input }, open, {
      spawn,
      spec,
      road: road(groundAt),
    });
    session = step.session;
    cars.push(session.car);
    events.push(...step.events);
  }
  return { cars, session, events, lands: events.filter((event) => event.type === "land") };
}

describe("leaving the ground", () => {
  test("a ramp throws the car up with the climb of its last metres", () => {
    const { cars } = drive(at(72, -5), 60, ramp);
    const first = cars.find(({ flight }) => flight);
    // 20 m/s up 20 % is 4 m/s, less the pull of the slope on the way up.
    expect(first?.flight?.climb).toBeGreaterThan(3.4);
    expect(first?.flight?.climb).toBeLessThan(4);
    expect(first?.flight?.y).toBeCloseTo(1, 0);
    expect(first?.z).toBeGreaterThan(5);
    expect(first?.z).toBeLessThan(5.4);
  });

  test("a flat road, a steady slope, a kerb up and a kerb down keep the wheels down", () => {
    const grounds: GroundAt[] = [
      () => 0,
      (_, z) => z * 0.3,
      (_, z) => z * -0.3,
      (_, z) => (z > 5 ? 0.15 : 0),
      (_, z) => (z > 5 ? 0 : 0.15),
      // A low island: up and down again within a metre.
      (_, z) => (z > 5 && z < 6 ? 0.15 : 0),
    ];
    for (const spec of [redHatchback, buggy, tank])
      for (const groundAt of grounds)
        for (const kmh of [5, 30, 60, 100, 200]) {
          const { cars } = drive(at(kmh), 60, groundAt, { throttle: 0.3 }, spec);
          expect(cars.some(({ flight }) => flight)).toBe(false);
        }
  });

  test("a crest throws the car only when it is fast", () => {
    const crest: GroundAt = (_, z) => 2 - Math.abs(z - 20) * 0.1;
    const flies = (kmh: number) => drive(at(kmh), 200, crest).cars.some(({ flight }) => flight);
    expect(flies(20)).toBe(false);
    expect(flies(30)).toBe(false);
    expect(flies(100)).toBe(true);
  });

  test("a car that stands does not leave the ground, and one that rolls over the edge falls", () => {
    expect(leaveGround(at(0, 5), at(0, 5.005), redHatchback, ramp)).toBeUndefined();
    const { cars, lands } = drive(at(6, 4.9), 60, ramp);
    expect(cars.some(({ flight }) => flight)).toBe(true);
    expect(lands).toHaveLength(1);
    expect(lands[0]).toMatchObject({ length: expect.closeTo(0.75, 0) as number });
  });

  test("a car that slides backwards over the edge flies too", () => {
    const back = { ...at(-60, -5), heading: Math.PI };
    expect(drive(back, 60, ramp).cars.some(({ flight }) => flight)).toBe(true);
  });
});

describe("in the air", () => {
  const start = (speed = 20): CarState => ({
    ...at(speed * 3.6),
    flight: { y: 1, climb: 4, above: 1, seconds: 0, length: 0, top: 1 },
  });

  test("only gravity counts: no gas, no brake, no steering", () => {
    const inputs: Partial<CarInput>[] = [
      {},
      { throttle: 1, steer: 1 },
      { brake: true },
      { handbrake: true, steer: -1 },
    ];
    for (const input of inputs) {
      let car = start();
      for (let tick = 0; tick < 30; tick++)
        car = flyStep(car, { ...idle, ...input }, redHatchback, () => 0).car;
      expect(car.speed).toBe(20);
      expect(car.x).toBe(0);
      expect(car.z).toBeCloseTo(10, 9);
      expect(car.heading).toBe(0);
      // y = 1 + 4 t - g t² / 2 after half a second.
      expect(car.flight?.y).toBeCloseTo(1 + 2 - 9.81 / 8, 9);
      expect(car.flight?.climb).toBeCloseTo(4 - 9.81 / 2, 9);
      expect(car.flight?.seconds).toBeCloseTo(0.5, 9);
      expect(car.flight?.length).toBeCloseTo(10, 9);
      expect(car.flight?.top).toBeCloseTo(1 + 16 / (2 * 9.81), 2);
      expect(car.tyres).toMatchObject({ frontSlip: 0, rearSlip: 0, rearLocked: false });
    }
  });

  test("the engine revs freely with the gas and falls back without it", () => {
    let car = start();
    for (let tick = 0; tick < 30; tick++)
      car = flyStep(car, { ...idle, throttle: 1 }, redHatchback, () => 0).car;
    const high = car.drive?.rpm ?? 0;
    expect(high).toBeGreaterThan(3000);
    expect(high).toBeLessThanOrEqual(redHatchback.redlineRpm);
    expect(car.drive?.braking).toBe(false);
    for (let tick = 0; tick < 5; tick++) car = flyStep(car, idle, redHatchback, () => 0).car;
    expect(car.drive?.rpm).toBeLessThan(high);
  });

  test("a car that took off in a slide goes on turning, but its path stays straight", () => {
    const tyres = {
      yawRate: 2,
      lateralAccel: 5,
      slipAngle: 1.4,
      frontSlip: 1,
      rearSlip: 1,
      rearLocked: true,
      roadSteer: 0.2,
    };
    // The path runs along +z; the nose points 1.4 rad to the left of it.
    let car: CarState = { ...start(), heading: 1.4, tyres };
    for (let tick = 0; tick < 12; tick++) car = flyStep(car, idle, redHatchback, () => 0).car;
    expect(car.heading).toBeCloseTo(1.8, 9);
    expect(car.x).toBeCloseTo(0, 9);
    expect(car.z).toBeCloseTo(4, 9);
    // Past 90° it flies backwards: the speed and the slip angle change their signs together.
    expect(car.speed).toBe(-20);
    expect(car.tyres?.slipAngle).toBeCloseTo(1.8 - Math.PI, 9);
    // The tracks of a tank hold no turn.
    expect(flyStep({ ...start(), tyres }, idle, tank, () => 0).car.heading).toBe(0);
  });

  test("the landing speed counts against the slope of the ground", () => {
    const low = (groundAt: GroundAt) => {
      let step = flyStep(start(), idle, redHatchback, groundAt);
      while (!step.landing) step = flyStep(step.car, idle, redHatchback, groundAt);
      return step;
    };
    const flat = low(() => 0);
    expect(flat.landing?.speed).toBeCloseTo(Math.sqrt(16 + 2 * 9.81), 0);
    expect(flat.car.flight).toBeUndefined();
    expect(flat.car).not.toHaveProperty("flight");
    expect(flat.landing?.seconds).toBeCloseTo(1.02, 1);
    expect(flat.landing?.length).toBeCloseTo(20.4, 0);
    /** A bank of this slope beyond a gorge; it is as high as the flat ground at 20.4 m. */
    const bank =
      (slope: number): GroundAt =>
      (_, z) =>
        z < 15 ? -50 : (z - 20.4) * slope;
    expect(low(bank(-0.2)).landing?.speed).toBeCloseTo((flat.landing?.speed ?? 0) - 4, 0);
    expect(low(bank(0.1)).landing?.speed).toBeCloseTo((flat.landing?.speed ?? 0) + 2, 0);
    // A wall of ground right at the landing does not count as a slope of 45° or more.
    expect(low((_, z) => (z > 18 ? 1 : 0)).landing?.speed).toBeLessThan(20);
  });
});

describe("the landing", () => {
  const high: GroundAt = (_, z) => (z > 5 ? 0 : 9);

  test("a jump over the ramp costs nothing, a fall from 9 m does", () => {
    const jump = drive(at(72, -5), 120, ramp);
    expect(jump.lands).toHaveLength(1);
    expect(jump.session.damage.health).toBe(100);
    const fall = drive(at(72, 0), 180, high);
    expect(fall.lands).toHaveLength(1);
    const crash = fall.events.find((event) => event.type === "crash");
    expect(crash).toMatchObject({ crash: { kind: "ground" } });
    expect(fall.session.damage.health).toBeLessThan(95);
    expect(fall.session.damage.health).toBeGreaterThan(50);
  });

  test("the buggy lands softer than the red car, and the tank hardly flies", () => {
    const health = (spec: VehicleSpec) =>
      drive(at(50, 0), 180, high, {}, spec).session.damage.health;
    expect(health(buggy)).toBeGreaterThan(health(redHatchback));
    const length = (spec: VehicleSpec) =>
      drive(at(55, -5), 180, ramp, {}, spec).lands.reduce((sum, land) => sum + land.length, 0);
    expect(length(tank)).toBeLessThan(length(redHatchback) - 1);
  });

  test("an explosion in the air leaves the wreck on the ground", () => {
    const wall = createCarCollisionGrid([
      [
        [-9, 12],
        [9, 12],
        [9, 14],
        [-9, 14],
      ],
    ]);
    const spawn = { x: 0, z: 0, heading: 0 };
    let session = { ...newCarSession(spawn), car: at(190, 4) };
    session = { ...session, damage: { ...session.damage, health: 10 } };
    for (let tick = 0; tick < 30; tick++)
      session = stepCarSession(session, idle, wall, { spawn, road: road(ramp) }).session;
    expect(session.wreck).toBeDefined();
    expect(session.car).not.toHaveProperty("flight");
  });

  test("driving on after the landing is the normal drive", () => {
    const { cars } = drive(at(72, -5), 240, ramp, { throttle: 1 });
    const down = cars.findLastIndex(({ flight }) => flight) + 1;
    const [landed, end] = [cars[down], cars.at(-1)] as [CarState, CarState];
    expect(landed.z).toBeGreaterThan(20);
    expect(end.speed).toBeGreaterThan(landed.speed + 2);
    let car = landed;
    for (let tick = down + 1; tick < 240; tick++) car = stepCar(car, { ...idle, throttle: 1 });
    expect(end).toEqual(car);
  });
});
