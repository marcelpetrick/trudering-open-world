// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: a landing on another car is a hit from above: damage by the falling speed and the masses,
// and the vehicle slides off the roof without a jump of its place.
import { describe, expect, test } from "vitest";
import { createCarCollisionGrid, isBlocked, type CollisionRing } from "../../../src/car/collision";
import type { CarInput, CarState } from "../../../src/car/physics";
import { stepOnRoof, type Roof } from "../../../src/car/roof";
import { newCarSession, stepCarSession, type CarEvent } from "../../../src/car/session";
import { redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { BUS, heightOf } from "../../../src/cars/carShapes";
import { boxContact, resolveCarAgainstBoxes, type CarBox } from "../../../src/cars/collision";
import type { OrientedSite } from "../../../src/street/furniture";
import { parkedBoxes, withParkedCars } from "../../../src/street/parkedCars";

const STEP = 1 / 60;
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const spawn = { x: 0, z: 0, heading: 0 };
/** A parked car across the way of the vehicle, or along it. */
const ACROSS = 0;
const ALONG = Math.PI / 2;

/** Rows of the street data with a hatchback, a small car and a delivery van. */
const [HATCHBACK, SMALL_CAR, DELIVERY_VAN] = [0, 5, 15];
/** The car of a row at (0, 0); those of the rows before it are far away. */
const sitesFor = (row: number, turn: number): OrientedSite[] =>
  Array.from({ length: row + 1 }, (_, i) => [900 * (row - i), 0, turn]);
const boxFor = (row: number, turn: number) => parkedBoxes(sitesFor(row, turn))[row] as CarBox;

interface Drop {
  readonly row?: number;
  readonly kind: Roof["kind"];
  readonly speed: number;
  readonly turn?: number;
  readonly aside?: number;
  readonly behind?: number;
  /** How far (m) over the roof it starts. */
  readonly over?: number;
  readonly climb?: number;
  readonly slip?: number;
  readonly houses?: readonly CollisionRing[];
  readonly spec?: VehicleSpec;
  readonly contains?: (x: number, z: number) => boolean;
  readonly seconds?: number;
}

/** Comes down over a car at (0, 0), as in the game: the grid, then the other cars. */
function drop({
  row = HATCHBACK,
  kind,
  speed,
  turn = ACROSS,
  aside = 0,
  behind = 0,
  over = 0.1,
  climb = -4,
  slip = 0,
  houses = [],
  spec = redHatchback,
  contains,
  seconds = 8,
}: Drop) {
  const box = boxFor(row, turn);
  const above = box.height + over;
  const bare = createCarCollisionGrid(houses);
  const grid = kind === "parked" ? withParkedCars(bare, sitesFor(row, turn)) : bare;
  const tyres = { yawRate: 0.4, lateralAccel: 0, slipAngle: slip, frontSlip: 0, rearSlip: 0 };
  const car = {
    ...{ x: aside, z: -behind, heading: 0, speed, steerAngle: 0 },
    tyres: { ...tyres, rearLocked: false, roadSteer: 0, loadShift: 0 },
    flight: { y: above, climb, above, top: 2, seconds: 0.5, length: 9 },
  } as CarState;
  let session = { ...newCarSession(spawn), car };
  const events: CarEvent[] = [];
  let [jump, inWall, asked] = [0, false, 0];
  const body = { halfLength: spec.length / 2, halfWidth: spec.width / 2 };
  const path: CarState[] = [];
  for (let tick = 0; tick < seconds * 60; tick++) {
    const before = session.car;
    const next = stepCarSession(session, idle, grid, {
      spawn,
      spec,
      road: { groundAt: () => 0, surfaceAt: () => "carriageway" },
      roofs: () => {
        asked += 1;
        return [{ ...box, kind, id: 7 }];
      },
      ...(contains && { contains }),
    });
    session = next.session;
    events.push(...next.events);
    if (kind !== "parked" && (session.car.flight?.above ?? 0) <= box.height) {
      const { halfLength, halfWidth } = body;
      const other = { ...box, speed: 0 };
      const { car: freed } = resolveCarAgainstBoxes(session.car, [other], halfLength, halfWidth);
      session = { ...session, car: freed };
    }
    const now = session.car;
    path.push(now);
    const way = Math.hypot(now.x - before.x, now.z - before.z);
    const pace = Math.max(Math.abs(before.speed), Math.abs(now.speed));
    jump = Math.max(jump, way - pace * STEP);
    const flat = { ...now };
    delete flat.flight;
    if (isBlocked(bare, flat, spec)) inWall = true;
  }
  const hits = events.filter((event) => event.type === "roof");
  const crashes = events.flatMap((event) => (event.type === "crash" ? [event.crash] : []));
  const lands = events.filter(({ type }) => type === "land");
  const overlaps = boxContact({ ...session.car, ...body }, box) !== undefined;
  return { session, hits, crashes, lands, jump, inWall, asked, overlaps, path };
}

/** A house from (x, z) to (x2, z2). */
const house = (x: number, z: number, x2: number, z2: number): CollisionRing => [
  [x, z],
  [x2, z],
  [x2, z2],
  [x, z2],
];

describe("REQ-067 a landing on another car", () => {
  for (const kind of ["parked", "traffic", "police"] as const)
    for (const speed of [0, 6, 15, 25, -5])
      for (const turn of [ACROSS, ALONG])
        test(`${kind} at ${speed} m/s, turned by ${turn.toFixed(1)}: no jump of its place`, () => {
          const { jump, overlaps, session, lands, hits, crashes } = drop({ kind, speed, turn });
          expect(jump).toBeLessThan(0.1);
          expect(overlaps).toBe(false);
          expect(session.car.flight).toBeUndefined();
          expect(lands).toHaveLength(1);
          // Both cars are hit once, by the falling speed.
          expect(hits).toMatchObject([{ roof: { kind, id: 7 } }]);
          expect(hits[0]).toHaveProperty("speed", expect.closeTo(4.3, 0));
          expect(crashes).toHaveLength(1);
          expect(crashes[0]).toMatchObject({ kind: "car", cost: 3 });
        });

  test("the damage grows with the falling speed, and a soft touch leaves none", () => {
    const cost = (climb: number) => drop({ kind: "parked", speed: 10, climb }).crashes[0]?.cost;
    expect([cost(-0.5), cost(-4), cost(-8)]).toEqual([undefined, 3, 7]);
    expect(drop({ kind: "parked", speed: 10, over: 0.02, climb: -0.5 }).hits).toHaveLength(0);
  });

  test("the hit is on the roof, under the vehicle", () => {
    const { hits } = drop({ kind: "traffic", speed: 0, aside: 1.5 });
    const [hit] = hits as [Extract<CarEvent, { type: "roof" }>];
    const box = boxFor(HATCHBACK, ACROSS);
    const spot = { x: hit.point[0], z: hit.point[1], heading: 0, halfLength: 0, halfWidth: 0 };
    expect(boxContact({ ...spot, halfLength: 1e-3, halfWidth: 1e-3 }, box)).toBeDefined();
    expect(Math.abs(hit.point[0] - 1.5)).toBeLessThan(1);
  });

  test("on the roof the speed falls slowly to a walk, and the car leaves it", () => {
    const { path } = drop({ kind: "traffic", speed: 6, turn: ALONG });
    const up = path.filter(({ flight }) => flight?.climb === 0);
    expect(up.length).toBeGreaterThan(20);
    for (const { speed, flight, tyres } of up) {
      expect(speed).toBeGreaterThanOrEqual(2);
      expect(flight?.above).toBeCloseTo(1.47, 6);
      // The time on the roof is no part of the jump.
      expect(flight).toMatchObject({
        seconds: up[0]?.flight?.seconds,
        length: up[0]?.flight?.length,
      });
      expect(tyres?.yawRate).toBe(0);
    }
  });

  test("walls on all sides but one: it finds the way out and never enters a wall", () => {
    const front = house(-20, 2.6, 20, 20);
    const back = house(-20, -20, 20, -2.6);
    const left = house(3.2, -20, 20, 20);
    const right = house(-20, -20, -3.2, 20);
    for (const houses of [[front], [front, back], [front, back, left], [front, back, right]]) {
      const run = drop({ kind: "parked", speed: 5, turn: ALONG, houses, seconds: 12 });
      expect(run.inWall).toBe(false);
      expect(run.jump).toBeLessThan(0.1);
      expect([run.overlaps, run.session.car.flight]).toEqual([false, undefined]);
    }
  });

  test("a car that creeps backwards into a wall finds the way out too", () => {
    const back = house(-20, -20, 20, -2.6);
    const run = drop({ kind: "parked", speed: -5, turn: ALONG, houses: [back], seconds: 12 });
    expect([run.inWall, run.overlaps, run.session.car.flight]).toEqual([false, false, undefined]);
    expect(run.jump).toBeLessThan(0.1);
  });

  test("the end of the playable area turns it round too", () => {
    const contains = (_: number, z: number) => z < 0.5;
    const run = drop({ kind: "parked", speed: 5, contains });
    expect([run.overlaps, run.session.car.flight]).toEqual([false, undefined]);
    expect(run.jump).toBeLessThan(0.1);
  });

  for (const [name, row, height] of [
    ["a small car", SMALL_CAR, 1.48],
    ["a delivery van", DELIVERY_VAN, 2.25],
  ] as const)
    for (const kind of ["parked", "traffic"] as const)
      test(`the roof of ${name} (${kind}) is as high as its body (REQ-077)`, () => {
        const { path, hits, jump, overlaps, session } = drop({ row, kind, speed: 6, turn: ALONG });
        expect(hits).toHaveLength(1);
        const up = path.filter(({ flight }) => flight?.climb === 0);
        expect(up.length).toBeGreaterThan(20);
        for (const { flight } of up) expect(flight?.above).toBeCloseTo(height + 0.01, 6);
        expect(jump).toBeLessThan(0.1);
        expect([overlaps, session.car.flight]).toEqual([false, undefined]);
      });

  test("at 1.6 m a car passes over a small car and runs into a delivery van (REQ-077)", () => {
    for (const kind of ["parked", "traffic"] as const) {
      const at = { kind, speed: 20, behind: 6, climb: 1, seconds: 0.15, turn: ALONG } as const;
      const small = drop({ ...at, row: SMALL_CAR, over: 1.6 - 1.48 });
      expect([small.session.car.speed, small.hits.length]).toEqual([20, 0]);
      const van = drop({ ...at, row: DELIVERY_VAN, over: 1.6 - 2.25 });
      expect(van.session.car.speed).toBeLessThan(19);
      expect(van.hits).toHaveLength(0);
    }
  });

  test("where two roofs come into question in one step, the higher one holds it", () => {
    const [low, high] = [boxFor(HATCHBACK, ACROSS), boxFor(SMALL_CAR, ACROSS)];
    const roofs = () => [
      { ...low, kind: "traffic" as const, id: 1 },
      { ...high, kind: "traffic" as const, id: 2 },
    ];
    const flight = { y: 1.5, climb: -9, above: 1.5, top: 2, seconds: 0.5, length: 9 };
    const tyres = { yawRate: 0, lateralAccel: 0, slipAngle: 0, frontSlip: 0, rearSlip: 0 };
    const from = {
      ...{ x: 0, z: 0, heading: 0, speed: 5, steerAngle: 0, flight },
      tyres: { ...tyres, rearLocked: false, roadSteer: 0, loadShift: 0 },
    } as CarState;
    const to = { ...from, flight: { ...flight, above: 1.35, y: 1.35 } };
    const landed = stepOnRoof(from, to, redHatchback, () => 0, roofs);
    expect(landed?.hit.roof.id).toBe(2);
    expect(landed?.car.flight?.above).toBeCloseTo(1.49, 9);
  });

  test("the roof of a school bus holds a car, 3 m above the road (REQ-103)", () => {
    const height = heightOf(BUS);
    const box = { ...boxFor(HATCHBACK, ACROSS), height, kind: "traffic" as const, id: 1 };
    const at = (above: number): CarState => ({
      ...{ x: 0, z: 0, heading: 0, speed: 5, steerAngle: 0 },
      flight: { y: above, climb: -9, above, top: 4, seconds: 0.5, length: 9 },
    });
    const landed = stepOnRoof(
      at(height + 0.1),
      at(height - 0.05),
      redHatchback,
      () => 0,
      () => [box],
    );
    expect(height).toBeGreaterThan(2.9);
    expect(landed?.car.flight?.above).toBeCloseTo(height + 0.01, 9);
  });

  test("beside a car, or lower than its roof, there is no roof", () => {
    expect(drop({ kind: "traffic", speed: 0, aside: 6 }).hits).toHaveLength(0);
    // Nobody looks for cars below the lowest roof, that of a saloon, nor over the highest one.
    const low = drop({ kind: "traffic", speed: 0, aside: 6, over: 1.41 - 1.46 });
    expect([low.hits.length, low.asked]).toEqual([0, 0]);
    // That one is the school bus, 3 m high (REQ-103).
    expect(drop({ kind: "traffic", speed: 0, over: 1.6, climb: 9, seconds: 0.5 }).asked).toBe(0);
  });

  test("a fast fall from above the roof to the ground in one step is a hit too", () => {
    const { hits, jump } = drop({ kind: "parked", speed: 5, over: 0.05, climb: -95 });
    expect(hits).toHaveLength(1);
    expect(jump).toBeLessThan(0.1);
  });

  test("the tank does not stay on a roof: it rolls over cars", () => {
    const { hits, asked } = drop({ kind: "traffic", speed: 10, spec: tank });
    expect([hits.length, asked]).toEqual([0, 0]);
  });
});
