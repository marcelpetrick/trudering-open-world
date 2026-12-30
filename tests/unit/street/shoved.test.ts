// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: a parked car is no wall. A hard hit shoves it along, and it is solid where it stops.
import { describe, expect, it } from "vitest";
import {
  collideCar,
  createCarCollisionGrid,
  type CollisionRing,
  type CrashContact,
} from "../../../src/car/collision";
import type { CarInput } from "../../../src/car/physics";
import { newCarSession, stepCarSession, type CarEvent } from "../../../src/car/session";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { CAR_MIX, CAR_SHAPES } from "../../../src/cars/carShapes";
import { boxContact, closingFor, type Box } from "../../../src/cars/collision";
import { bodyHeading } from "../../../src/cars/flight";
import { FLAT_HEIGHT, heightAt, pressHeight, type Press } from "../../../src/cars/press";
import { parkedCarAt } from "../../../src/police/chase";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife, type OrientedSite } from "../../../src/street/furniture";
import { parkedBoxes, withParkedCars } from "../../../src/street/parkedCars";

const STEP = 1 / 60;
const coast: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const spawn = { x: 0, z: 0, heading: 0 };
/** Faces the way of the car (a rear hit) or stands across it (a side hit). */
const ALONG = Math.PI / 2;
const ACROSS = 0;

/** Two houses 1.5 m apart at x = 40, less than the red car is wide. */
const SLOT: readonly CollisionRing[] = [-1, 1].map((side) => [
  [40 + side * 0.75, -20],
  [40 + side * 20, -20],
  [40 + side * 20, 20],
  [40 + side * 0.75, 20],
]);

interface Run {
  readonly kmh: number;
  readonly sites: readonly OrientedSite[];
  readonly houses?: readonly CollisionRing[];
  readonly spec?: VehicleSpec;
  readonly input?: CarInput;
  readonly seconds?: number;
}

const corners = ({ x, z, heading, halfLength, halfWidth }: Box) =>
  [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ].map(([a = 0, b = 0]) => {
    const [along, side] = [a * halfLength, b * halfWidth];
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    return [x + along * sin + side * cos, z + along * cos - side * sin] as const;
  });

/** Drives from the origin towards +z, at parked cars and houses. */
function run({ kmh, sites, houses = [], spec = redHatchback, input = coast, seconds = 6 }: Run) {
  const field = createBreakables({
    grid: withParkedCars(createCarCollisionGrid(houses), sites),
    street: { ...emptyStreetLife(), parkedCars: [...sites] },
    trees: [],
    groundAt: () => 0,
  });
  let session = newCarSession(spawn);
  session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
  const events: CarEvent[] = [];
  const knocks: ReturnType<typeof field.step>["knocks"][number][] = [];
  const speeds: number[] = [];
  let [row, longest, deepest] = [0, 0, 0];
  for (let tick = 0; tick < seconds * 60; tick++) {
    const next = stepCarSession(session, input, field.grid, {
      spawn,
      spec,
      damage: false,
      breaks: (obstacle, contact, car, earlier, { mass, width }) =>
        field.strike(obstacle, contact, { ...car, mass, width }, earlier),
    });
    session = next.session;
    events.push(...next.events);
    speeds.push(session.car.speed);
    const hull = { ...session.car, length: spec.length, width: spec.width };
    knocks.push(...field.step(STEP, hull).knocks);
    const box = { ...hull, halfLength: hull.length / 2, halfWidth: hull.width / 2 };
    const depth = Math.max(0, ...field.parkedCars().map((car) => boxContact(car, box)?.depth ?? 0));
    row = depth > 0.001 ? row + 1 : 0;
    longest = Math.max(longest, row);
    for (const car of field.parkedCars())
      for (const [, z] of corners(car)) deepest = Math.max(deepest, z);
  }
  const box = field.parkedCars()[0] as Box;
  return { field, session, events, knocks, speeds, longest, deepest, box };
}

describe("REQ-059 a parked car", () => {
  it("holds below 25 km/h and is shoved from there on", () => {
    const held = run({ kmh: 24, sites: [[0, 5, ALONG]] });
    expect(held.box).toMatchObject({ x: 0, z: 5 });
    expect(held.field.breaks).toEqual([]);
    expect(held.field.shoved()).toEqual([]);
    expect(held.session.car.speed).toBeCloseTo(0, 2);

    const shoved = run({ kmh: 27, sites: [[0, 5, ALONG]] });
    expect(shoved.field.breaks).toMatchObject([{ kind: "parkedCar", parked: 0 }]);
    expect(shoved.box.z).toBeGreaterThan(5.8);
    expect(shoved.box.z).toBeLessThan(9);
    expect(shoved.box.x).toBeCloseTo(0, 1);
  });

  it("is in the list of what broke once, however often it is shoved (REQ-080)", () => {
    const sites: OrientedSite[] = [
      [0, 5, ALONG],
      [30, 5, ALONG],
    ];
    const { field } = run({ kmh: 40, sites });
    const shove = (row: number, impactSpeed: number) => {
      const { x, z } = field.parkedCars()[row] as Box;
      const cars = [...field.grid.cells.values()].flat().filter(({ kind }) => kind === "parked");
      const car = cars.find(({ bounds }) => Math.abs((bounds.minX + bounds.maxX) / 2 - x) < 1);
      const contact: CrashContact = {
        kind: "building",
        point: [x, z - 2],
        normal: [0, -1],
        impactSpeed,
      };
      const hitter = { x, z: z - 4, heading: 0, speed: impactSpeed, mass: 1200, width: 1.8 };
      expect(field.strike(car as object, contact, hitter)).toBeDefined();
      for (let tick = 0; tick < 600; tick++) field.step(STEP);
    };
    shove(1, 12);
    for (const speed of [13, 14, 15]) shove(0, speed);
    expect(field.breaks.map(({ parked, speed }) => [parked, speed])).toEqual([
      [0, 15],
      [1, 12],
    ]);
  });

  it("counts for the police as a hit at this parked car, held or shoved (REQ-051)", () => {
    const sites: OrientedSite[] = [
      [40, 40, ALONG],
      [0, 5, ALONG],
    ];
    const rowsHit = (kmh: number) => {
      const before = parkedBoxes(sites);
      const { events, field } = run({ kmh, sites });
      expect(field.breaks).toHaveLength(kmh < 25 ? 0 : 1);
      return events.flatMap((event) =>
        event.type === "crash" && event.crash.kind === "building"
          ? [parkedCarAt(before, event.crash.point)]
          : [],
      );
    };
    // The car may roll against it once more where it stopped, so only the first hit is judged.
    expect(rowsHit(20)[0]).toBe(1);
    expect(rowsHit(60)[0]).toBe(1);
  });

  it("takes over most of the speed, as in a hit of two equal cars", () => {
    const { speeds, field } = run({ kmh: 60, sites: [[0, 6, ALONG]], seconds: 0.6 });
    // 35 % of the speed stays: half of it less the bounce of 0.3.
    expect(field.breaks[0]?.keep).toBeCloseTo(0.35, 2);
    expect(speeds.at(-1)).toBeLessThan((0.35 * 60) / 3.6);
    expect(speeds.at(-1)).toBeGreaterThan((0.25 * 60) / 3.6);
    const [car] = field.shoved();
    expect(car?.body.vz).toBeGreaterThan(speeds.at(-1) as number);
  });

  it("goes the farther the harder the hit, turns when it is hit off its middle, and rests", () => {
    const way = (kmh: number) => run({ kmh, sites: [[0, 6, ALONG]] }).box.z - 6;
    expect(way(60)).toBeGreaterThan(2 * way(35));
    const { field, box } = run({ kmh: 60, sites: [[1.4, 6, ACROSS]] });
    const [car] = field.shoved();
    expect(Math.abs(bodyHeading(car?.body as never) - Math.PI / 2)).toBeGreaterThan(0.3);
    expect(car?.body).toMatchObject({ resting: true, face: "wheels" });
    expect(box.heading).toBeCloseTo(bodyHeading(car?.body as never), 9);
  });

  it("stays on its wheels, also in a hard hit on its side", () => {
    const { field, longest } = run({ kmh: 150, sites: [[0.8, 8, ACROSS]], seconds: 12 });
    const [car] = field.shoved();
    expect(car?.body.peak).toBeLessThan(0.05);
    expect(car?.body).toMatchObject({ resting: true, face: "wheels" });
    expect(longest).toBeLessThanOrEqual(3);
  });

  it.each(
    [...new Set(CAR_MIX)].map((variant) => ({ name: CAR_SHAPES[variant]?.name ?? "", variant })),
  )("the $name stays on its wheels in a hit on its side at 90 km/h (REQ-082)", ({ variant }) => {
    const row = CAR_MIX.indexOf(variant);
    const far = (i: number): OrientedSite => [90, 9 * i, ACROSS];
    const sites = CAR_MIX.map((_, i): OrientedSite => (i === row ? [0.8, 8, ACROSS] : far(i)));
    const { field } = run({ kmh: 90, sites, seconds: 12 });
    expect(field.shoved()).toMatchObject([{ id: row, body: { resting: true, face: "wheels" } }]);
  });

  it.each([0, 3])("never enters a house, nor the car that pushes it (variant %d)", (variant) => {
    const house: CollisionRing = [
      [-20, 12],
      [20, 12],
      [20, 20],
      [-20, 20],
    ];
    // The parked cars before it only choose its shape: 3 is the longest and widest, the van.
    const away = Array.from({ length: variant }, (_, i): OrientedSite => [-60 - 9 * i, -60, 0]);
    for (const kmh of [40, 90, 180])
      for (const heading of [ALONG, ACROSS, 0.6]) {
        const sites = [...away, [0.3, 6.5, heading] as OrientedSite];
        const gas = { ...coast, throttle: 1 };
        const { deepest, longest, knocks } = run({ kmh, sites, houses: [house], input: gas });
        expect(deepest, `${kmh} km/h, ${heading}`).toBeLessThan(12.005);
        // It may need a few steps to push the fast car back from the wall.
        expect(longest, `${kmh} km/h, ${heading}`).toBeLessThanOrEqual(5);
        // A soft hit does not take it as far as the house.
        if (kmh < 90) continue;
        expect(knocks[0], `${kmh} km/h, ${heading}`).toMatchObject({
          index: variant,
          dent: [expect.closeTo(0), 0, expect.closeTo(-1)],
        });
        expect(knocks[0]?.z).toBeCloseTo(12, 1);
        expect(knocks.every(({ speed }) => speed >= 1.5)).toBe(true);
      }
  });

  it("stops as it was in a gap between two houses that leaves it no room to turn", () => {
    const { halfLength, halfWidth } = run({ kmh: 0, sites: [[0, 5, ALONG]], seconds: 0 }).box;
    const gap = halfWidth + 0.02;
    const house = (from: number, to: number): CollisionRing => [
      [from, -20],
      [to, -20],
      [to, 40],
      [from, 40],
    ];
    const sites: OrientedSite[] = [[0, 5, ALONG]];
    const houses = [house(-20, -gap), house(gap, 20)];
    const field = createBreakables({
      grid: withParkedCars(createCarCollisionGrid(houses), sites),
      street: { ...emptyStreetLife(), parkedCars: sites },
      trees: [],
      groundAt: () => 0,
    });
    const parked = [...field.grid.cells.values()].flat().find(({ kind }) => kind === "parked");
    const contact: CrashContact = {
      ...{ point: [0.6, 5 - halfLength], normal: [0, -1], impactSpeed: 20 },
      kind: "building",
    };
    field.strike(parked as object, contact, { ...spawn, speed: 20, mass: 1250, width: 1.7 });
    for (let tick = 0; tick < 600; tick++) {
      field.step(STEP);
      for (const [x] of corners(field.parkedCars()[0] as Box))
        expect(Math.abs(x), `step ${tick}`).toBeLessThan(gap + 0.001);
    }
    const [car] = field.shoved();
    const { heading, x, z } = field.parkedCars()[0] as Box;
    expect(car?.body).toMatchObject({ x, z, vx: 0, vz: 0, wy: 0, resting: true });
    expect(bodyHeading(car?.body as never)).toBeCloseTo(heading, 9);
    expect(Math.abs(Math.sin(heading))).toBeLessThan(0.05);
  });

  it("lets a vehicle out that it pins against a house, and is solid once that has left", () => {
    const house = (from: number, to: number): CollisionRing => [
      [from, -20],
      [to, -20],
      [to, 20],
      [from, 20],
    ];
    // 0.2 m too little room for the parked car and the red car side by side.
    const { width, length } = redHatchback;
    const { halfWidth } = parkedBoxes([[0, 0, ALONG]])[0] as Box;
    const wall = -width / 2 - 2 * halfWidth + 0.2;
    const houses = [house(-30, wall), house(width / 2 + 0.01, 30)];
    const sites: OrientedSite[] = [[wall + halfWidth + 0.01, 0, ALONG]];
    const field = createBreakables({
      grid: withParkedCars(createCarCollisionGrid(houses), sites),
      street: { ...emptyStreetLife(), parkedCars: sites },
      trees: [],
      groundAt: () => 0,
    });
    const parked = () =>
      [...new Set([...field.grid.cells.values()].flat())].filter(({ kind }) => kind === "parked");
    const contact: CrashContact = {
      ...{ point: [-width / 2, 0], normal: [1, 0], impactSpeed: 8 },
      kind: "building",
    };
    field.strike(parked()[0] as object, contact, { ...spawn, speed: 8, mass: 1250, width });
    let session = newCarSession(spawn);
    const drive = (input: CarInput, seconds: number) => {
      for (let tick = 0; tick < seconds * 60; tick++) {
        session = stepCarSession(session, input, field.grid, { spawn, damage: false }).session;
        field.step(STEP, { ...session.car, length, width });
      }
    };
    drive(coast, 2);
    expect(field.shoved()[0]?.body.resting).toBe(true);
    expect([parked().length, session.car.z]).toEqual([0, 0]);
    drive({ ...coast, throttle: 1 }, 4);
    expect(session.car.z).toBeGreaterThan(10);
    expect(parked()).toHaveLength(1);
  });

  it("is solid at once when the vehicle is stuck somewhere else", () => {
    const { field, box } = run({ kmh: 60, sites: [[0, 6, ALONG]], houses: SLOT, seconds: 0.2 });
    const solid = () => [...field.grid.cells.values()].flat().some(({ kind }) => kind === "parked");
    expect(solid()).toBe(false);
    // Between the two houses, which leave it too little room.
    const { length, width } = redHatchback;
    for (let tick = 0; tick < 300; tick++)
      field.step(STEP, { ...{ x: 40, z: 0 }, heading: 0, length, width });
    expect(box.z).toBeGreaterThan(6);
    expect(field.shoved()[0]?.body.resting).toBe(true);
    expect(solid()).toBe(true);
  });

  it("is solid where it stops, and its old place is free", () => {
    const { field, box } = run({ kmh: 60, sites: [[0, 6, ALONG]] });
    const state = { heading: 0, speed: 5, steerAngle: 0 };
    const at = (x: number, from: number, to: number) =>
      collideCar(field.grid, { ...state, x, z: from }, { ...state, x, z: to });
    expect(at(0, -4, 4).contact).toBeUndefined();
    const { contact, obstacle } = at(0, box.z - 6, box.z);
    expect(contact?.kind).toBe("building");
    expect(parkedCarAt(field.parkedCars(), contact?.point ?? [0, 0])).toBe(0);
    // It can be shoved again, and it holds again below the limit.
    const car = { ...spawn, speed: 20, mass: 1250, width: 1.7 };
    expect(field.gives(obstacle as object)).toBe(false);
    const strike = (impactSpeed: number) =>
      field.strike(obstacle as object, { ...(contact as CrashContact), impactSpeed }, car);
    expect(strike(24.9 / 3.6)).toBeUndefined();
    expect(strike(25 / 3.6)).toMatchObject({ kind: "parkedCar", parked: 0 });
    for (let i = 0; i < 300; i++) field.step(STEP);
    expect(field.shoved()).toHaveLength(1);
    expect(field.parkedCars()[0]?.z).toBeGreaterThan(box.z);
  });

  it("is dented from above by a landing, and stays a solid car at its place (REQ-067)", () => {
    const sites: OrientedSite[] = [
      [40, 6, ALONG],
      [0, 6, ALONG],
    ];
    const { field } = run({ kmh: 0, sites, seconds: 0 });
    const box = field.parkedCars()[1] as Box;
    const roofs = field.roofs();
    expect(roofs).toEqual([
      { ...field.parkedCars()[0], kind: "parked", id: 0 },
      { ...box, kind: "parked", id: 1 },
    ]);
    const { height } = CAR_SHAPES[1] as (typeof CAR_SHAPES)[number];
    expect(field.press(1, [0.3, 6.5], 5, 2500)).toEqual({
      ...{ index: 1, x: 0.3, y: height, z: 6.5 },
      ...{ speed: closingFor(5, 2500), dent: [0, -1, 0] },
    });
    // It has a body of its own now, which rests.
    expect(field.shoved()).toMatchObject([{ id: 1, body: { x: 0, z: 6, resting: true } }]);
    expect(field.lying()).toEqual([box]);
    // A second landing dents the same car again.
    expect(field.press(1, [0, 6], 3, 1250)).toMatchObject({ index: 1, speed: 3 });
    expect(field.shoved()).toHaveLength(1);
    expect(field.step(STEP).slid).toEqual([]);
    const pose = { x: 0, z: 6, heading: 0, speed: 5, steerAngle: 0 };
    expect(collideCar(field.grid, { ...pose, z: -2 }, pose).contact?.kind).toBe("building");
    // A flat car is no roof.
    field.drop(collideCar(field.grid, { ...pose, z: -2 }, pose).obstacle as object);
    expect(field.roofs()).toHaveLength(1);
  });

  it("needs more speed from the light buggy", () => {
    const limit = 25 * Math.sqrt(1250 / buggy.mass);
    const at = (kmh: number) => run({ kmh, sites: [[0, 5, ALONG]], spec: buggy }).field.breaks;
    expect(at(limit - 2)).toHaveLength(0);
    expect(at(limit + 2)).toHaveLength(1);
  });

  it("is crushed by the tank at its new place, and is no obstacle then", () => {
    const { field, box } = run({ kmh: 60, sites: [[0, 6, ALONG]] });
    const pose = { x: 0, z: box.z, heading: 0, speed: 0, steerAngle: 0 };
    const { obstacle } = collideCar(field.grid, { ...pose, z: box.z - 8 }, pose);
    expect(field.lying()).toEqual([box]);
    expect(field.standingCars()).toEqual([box]);
    expect(field.drop(obstacle as object)).toBe(0);
    expect(field.shoved()).toMatchObject([{ id: 0, press: { version: 0 } }]);
    expect(field.standingCars()).toEqual([]);
    // The traffic drives over it.
    expect(field.lying()).toEqual([]);
    expect(collideCar(field.grid, { ...pose, z: box.z - 8 }, pose).contact).toBeUndefined();
    // Anything else that the tank flattens is no parked car.
    expect(field.drop({ bounds: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 } })).toBeUndefined();
  });

  /** The parked car at z = 6, shoved along by a hit from the south. */
  function shovedCar(onStreet: (x: number, z: number) => boolean) {
    const sites: OrientedSite[] = [
      [40, 6, ALONG],
      [0, 6, ALONG],
    ];
    const field = createBreakables({
      grid: withParkedCars(createCarCollisionGrid([]), sites),
      street: { ...emptyStreetLife(), parkedCars: sites },
      trees: [],
      groundAt: () => 0,
      onStreet,
    });
    const from = { ...spawn, speed: 20, steerAngle: 0 };
    const shove = () => {
      const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z: 30 });
      if (!contact) throw new Error("The car must meet the parked car");
      field.strike(obstacle, contact, { ...car, speed: 20, mass: 1250, width: 1.7 });
    };
    shove();
    const wait = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) field.step(STEP);
    };
    return { field, wait, shove };
  }

  it("is not pushed by a car that flies over it (REQ-067)", () => {
    const end = (above?: number) => {
      const { field } = shovedCar(() => true);
      for (let tick = 0; tick < 120; tick++) {
        const { x, z } = field.parkedCars()[1] as Box;
        const flight = above === undefined ? undefined : { above };
        field.step(STEP, { x: x + 0.5, z, heading: 0, length: 4, width: 1.8, flight });
      }
      const { x, z } = field.parkedCars()[1] as Box;
      return [x, z];
    };
    const alone = shovedCar(() => true);
    alone.wait(2);
    const { x, z } = alone.field.parkedCars()[1] as Box;
    // It is a saloon, 1.42 m high.
    expect(end(1.43)).toEqual([x, z]);
    expect(end(1.42)).toEqual(end());
    expect(end()).not.toEqual([x, z]);
  });

  it("tells the traffic while it slides, and is a plain box once it stands", () => {
    const { field, wait } = shovedCar(() => true);
    wait(0.5);
    const [car] = field.shoved();
    expect(field.lying()).toEqual([{ ...field.parkedCars()[1], sliding: car?.body }]);
    wait(6);
    expect(car?.body.resting).toBe(true);
    expect(field.lying()).toEqual([field.parkedCars()[1]]);
  });

  it("is towed off the street after 30 s when no part of it is in view", () => {
    const { field, wait } = shovedCar(() => true);
    const hidden = () => false;
    wait(29.9);
    expect(field.towCars(hidden)).toEqual([]);
    wait(0.2);
    const { x, z, halfLength, halfWidth } = field.parkedCars()[1] as Box;
    expect(field.towCars(() => true)).toEqual([]);
    // Only its front left corner is in view.
    const corner = (cx: number, cz: number) => cx > x + 0.5 && cz > z + 0.5;
    expect(field.towCars(corner)).toEqual([]);
    expect(field.shoved()).toHaveLength(1);

    const { grid } = field;
    expect(field.towCars(hidden)).toEqual([1]);
    expect(field.towCars(hidden)).toEqual([]);
    expect(field.shoved()).toEqual([]);
    expect(field.lying()).toEqual([]);
    expect(field.standingCars()).toEqual([field.parkedCars()[0]]);
    // Nothing is left of it in the grid, and a crash at its outline is no hit at a parked car.
    expect(field.grid).not.toBe(grid);
    const from = { x, z: z - 9, heading: 0, speed: 5, steerAngle: 0 };
    expect(collideCar(field.grid, from, { ...from, z: z + 9 }).contact).toBeUndefined();
    expect(parkedCarAt(field.parkedCars(), [x, z - halfLength])).toBeUndefined();
    expect(parkedCarAt(field.parkedCars(), [x + halfWidth, z])).toBeUndefined();
  });

  it("stays beside the street, also when one corner was on it for a while", () => {
    const beside = shovedCar(() => false);
    beside.wait(40);
    expect(beside.field.towCars(() => false)).toEqual([]);
    expect(beside.field.lying()).toHaveLength(1);
    // The street ends right behind its first place: it slides off it.
    const off = shovedCar((_x, z) => z < 6);
    off.wait(40);
    expect(off.field.towCars(() => false)).toEqual([]);
    // Shoved onto it later, it counts from then on.
    const later = shovedCar((_x, z) => z > 30);
    later.wait(40);
    expect(later.field.towCars(() => false)).toEqual([]);
    later.shove();
    later.wait(25);
    expect(later.field.parkedCars()[1]?.z).toBeGreaterThan(30);
    expect(later.field.towCars(() => false)).toEqual([]);
    later.wait(6);
    expect(later.field.towCars(() => false)).toEqual([1]);
  });

  it("is flattened by the tank where it was parked", () => {
    const { events, field } = run({ kmh: 20, sites: [[0, 8, ALONG]], spec: tank });
    const crush = events.find(({ type }) => type === "crush");
    expect(crush).toMatchObject({ kind: "parked" });
    expect(field.drop((crush as { obstacle: object }).obstacle)).toBe(0);
    // It has a shape of its own from then on, and it stays where it stands (REQ-082).
    expect(field.shoved()).toMatchObject([{ id: 0, body: { x: 0, z: 8, resting: true } }]);
    expect(field.standingCars()).toEqual([]);
    expect(field.parkedCars()).toHaveLength(1);
  });

  describe("under the tank (REQ-082)", () => {
    const { length, width, crushes } = tank;
    /** A saloon at z = 20 (nose to the north), and a tank that drives north from z = 0. */
    function under(until: number, vehicle: object = { crushes }) {
      const sites: OrientedSite[] = [
        [60, 0, ALONG],
        [0, 20, ALONG],
      ];
      const field = createBreakables({
        grid: withParkedCars(createCarCollisionGrid([]), sites),
        street: { ...emptyStreetLife(), parkedCars: sites },
        trees: [],
        groundAt: () => 0,
        onStreet: () => true,
      });
      const pose = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
      const at = () => collideCar(field.grid, pose, { ...pose, z: 40 }).obstacle;
      field.drop(at() as object);
      let changes = 0;
      for (let z = 14; z <= until; z += 0.1) {
        const hull = { ...pose, z, length, width, ...vehicle };
        changes += field.step(STEP, hull).slid.length;
      }
      const [car] = field.shoved();
      return { field, changes, at, press: car?.press as Press };
    }

    it("goes flat, tells each change, and is no obstacle behind the tank", () => {
      const { field, changes, at, press } = under(40);
      expect(pressHeight(press)).toBeLessThan(FLAT_HEIGHT);
      expect(changes).toBe(press.version);
      expect(changes).toBeGreaterThan(5);
      expect(at()).toBeUndefined();
      expect(field.roofs().map(({ id }) => id)).toEqual([0]);
    });

    it("half pressed it is solid again once the tank has gone back, as high as it still is", () => {
      const { field, at, press } = under(15.6);
      expect(heightAt(press, 0, -2.1)).toBeLessThan(0.7);
      expect(pressHeight(press)).toBeCloseTo(1.42, 6);
      expect(at()).toBeUndefined();
      // The tank backs away.
      field.step(STEP, { x: 0, z: 5, heading: 0, length, width, ...{ crushes } });
      expect(at()).toBeDefined();
      expect(field.standingCars()).toHaveLength(2);
      // It stands, but nobody drives a pressed car away (REQ-098).
      expect([field.parkedWhole(0), field.parkedWhole(1)]).toEqual([true, false]);
      const roof = field.roofs().find(({ id }) => id === 1);
      expect(roof?.height).toBeCloseTo(1.42, 6);
      // It drives on: the same car goes down further.
      const before = press.version;
      field.drop(at() as object);
      field.step(STEP, { x: 0, z: 20, heading: 0, length, width, ...{ crushes } });
      expect(field.shoved()[0]?.press).toBe(press);
      expect(press.version).toBeGreaterThan(before);
    });

    it("leaves nothing when it is towed while the tank still stands on it", () => {
      const { field } = under(15.6);
      const tankAt = (z: number) => ({ x: 0, z, heading: 0, length, width, crushes });
      for (let t = 0; t < 31; t += STEP) field.step(STEP, tankAt(15.6));
      expect(field.towCars(() => false)).toEqual([1]);
      field.step(STEP, tankAt(-20));
      expect(field.standingCars()).toEqual([field.parkedCars()[0]]);
      expect(field.roofs().map(({ id }) => id)).toEqual([0]);
    });

    it("stays down while one of two vehicles is on it, and each of them presses (REQ-104)", () => {
      const { field, at, press } = under(15.6);
      const tankAt = (z: number) => ({ x: 0, z, heading: 0, length, width, crushes });
      const far = { ...tankAt(-20), crushes: false };
      // The second one of the list still stands there.
      field.step(STEP, far, tankAt(15.6));
      expect(at()).toBeUndefined();
      const before = press.version;
      field.step(STEP, far, tankAt(18));
      expect(press.version).toBeGreaterThan(before);
      field.step(STEP, far, tankAt(5));
      expect(at()).toBeDefined();
    });

    it("is not pressed by the red car, nor by a tank in the air", () => {
      expect(under(40, { crushes: false }).press.version).toBe(0);
      expect(under(40, { crushes, flight: { above: 3 } }).press.version).toBe(0);
    });
  });
});
