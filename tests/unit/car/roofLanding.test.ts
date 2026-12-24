// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: a landing on another car is a hit from above: damage by the falling speed and the masses,
// and the vehicle slides off the roof without a jump of its place.
import { describe, expect, test } from "vitest";
import { createCarCollisionGrid, isBlocked, type CollisionRing } from "../../../src/car/collision";
import type { CarInput, CarState } from "../../../src/car/physics";
import type { Roof } from "../../../src/car/roof";
import { newCarSession, stepCarSession, type CarEvent } from "../../../src/car/session";
import { redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { boxContact, resolveCarAgainstBoxes, type Box } from "../../../src/npc/collision";
import { isOver, parkedBoxes, withParkedCars } from "../../../src/street/parkedCars";

const STEP = 1 / 60;
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const spawn = { x: 0, z: 0, heading: 0 };
/** A parked car across the way of the vehicle, or along it. */
const ACROSS = 0;
const ALONG = Math.PI / 2;

interface Drop {
  readonly kind: Roof["kind"];
  readonly speed: number;
  readonly turn?: number;
  readonly aside?: number;
  readonly above?: number;
  readonly climb?: number;
  readonly slip?: number;
  readonly houses?: readonly CollisionRing[];
  readonly spec?: VehicleSpec;
  readonly contains?: (x: number, z: number) => boolean;
  readonly seconds?: number;
}

/** Comes down over a car at (0, 0), as in the game: the grid, then the other cars. */
function drop({
  kind,
  speed,
  turn = ACROSS,
  aside = 0,
  above = 1.6,
  climb = -4,
  slip = 0,
  houses = [],
  spec = redHatchback,
  contains,
  seconds = 8,
}: Drop) {
  const [box] = parkedBoxes([[0, 0, turn]]) as [Box];
  const bare = createCarCollisionGrid(houses);
  const grid = kind === "parked" ? withParkedCars(bare, [[0, 0, turn]]) : bare;
  const tyres = { yawRate: 0.4, lateralAccel: 0, slipAngle: slip, frontSlip: 0, rearSlip: 0 };
  const car = {
    ...{ x: aside, z: 0, heading: 0, speed, steerAngle: 0 },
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
    if (kind !== "parked" && !isOver(session.car.flight)) {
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
    expect(drop({ kind: "parked", speed: 10, above: 1.52, climb: -0.5 }).hits).toHaveLength(0);
  });

  test("the hit is on the roof, under the vehicle", () => {
    const { hits } = drop({ kind: "traffic", speed: 0, aside: 1.5 });
    const [hit] = hits as [Extract<CarEvent, { type: "roof" }>];
    const [box] = parkedBoxes([[0, 0, ACROSS]]) as [Box];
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
      expect(flight?.above).toBeCloseTo(1.51, 6);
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

  test("beside a car, or lower than its roof, there is no roof", () => {
    expect(drop({ kind: "traffic", speed: 0, aside: 6 }).hits).toHaveLength(0);
    const low = drop({ kind: "traffic", speed: 0, aside: 6, above: 1.5 });
    expect([low.hits.length, low.asked]).toEqual([0, 0]);
    // While it is still higher nobody looks for cars.
    expect(drop({ kind: "traffic", speed: 0, climb: 9, seconds: 0.5 }).asked).toBe(0);
  });

  test("a fast fall from above the roof to the ground in one step is a hit too", () => {
    const { hits, jump } = drop({ kind: "parked", speed: 5, above: 1.55, climb: -95 });
    expect(hits).toHaveLength(1);
    expect(jump).toBeLessThan(0.1);
  });

  test("the tank does not stay on a roof: it rolls over cars", () => {
    const { hits, asked } = drop({ kind: "traffic", speed: 10, spec: tank });
    expect([hits.length, asked]).toEqual([0, 0]);
  });
});
