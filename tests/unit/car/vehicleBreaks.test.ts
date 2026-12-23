// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058 with REQ-059: each vehicle drives through what breaks by its mass and its width, a house
// stops all of them, and what the tank crushes leaves the one grid of everybody.
import { describe, expect, it } from "vitest";
import {
  createCarCollisionGrid,
  isBlocked,
  withPosts,
  type CarCollisionGrid,
} from "../../../src/car/collision";
import type { CarInput } from "../../../src/car/physics";
import { newCarSession, stepCarSession, type CarEvent } from "../../../src/car/session";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { clearOfWalls } from "../../../src/police/space";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife, type StreetLifeData } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";

const gas: CarInput = { throttle: 1, steer: 0, brake: false, handbrake: false };
const spawn = { x: 0, z: 0, heading: 0 };
/** The middle of the thing in the way. */
const AT = 14;
const across = (from: number, to: number) => ({
  p: [
    [from, AT],
    [to, AT],
  ] as const,
  h: 1.2,
});
const tree = (height: number, x = 0.3) => ({ x, z: AT, height });

function world({
  street = {},
  trees = [],
  grid = createCarCollisionGrid([]),
}: {
  street?: Partial<StreetLifeData>;
  trees?: ReturnType<typeof tree>[];
  grid?: CarCollisionGrid;
}) {
  const trunks = trees.map(({ x, z }) => ({ x, z, radius: 0.25 }));
  const cells = new Map(grid.cells);
  for (const [key, items] of createCarCollisionGrid([], trunks).cells)
    cells.set(key, [...(cells.get(key) ?? []), ...items]);
  return createBreakables({
    grid: { ...grid, cells },
    street: { ...emptyStreetLife(), ...street },
    trees,
    groundAt: () => 0,
  });
}

/** Drives from (0, 0) along +z at `kmh` with full throttle, as main.ts does. */
function drive(field: ReturnType<typeof world>, spec: VehicleSpec, kmh: number, ticks = 150) {
  let session = newCarSession(spawn);
  session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
  const events: CarEvent[] = [];
  let slowest = Infinity;
  for (let tick = 0; tick < ticks; tick++) {
    const step = stepCarSession(session, gas, field.grid, {
      spawn,
      spec,
      breaks: (obstacle, contact, car, earlier) =>
        field.strike(obstacle, contact, { ...car, mass: spec.mass, width: spec.width }, earlier),
    });
    session = step.session;
    slowest = Math.min(slowest, session.car.speed * 3.6);
    for (const event of step.events) {
      events.push(event);
      if (event.type === "crush") field.drop(event.obstacle);
    }
  }
  return { car: session.car, health: session.damage.health, events, slowest };
}

describe("the tank and what gives way (REQ-058, REQ-059)", () => {
  it.each([
    ["hedge", { street: { hedges: [across(-20, 20)] } }],
    ["fence", { street: { fences: [across(-20, 20)] } }],
    ["bigTree", { trees: [tree(16)] }],
    [
      "busShelter",
      {
        street: {
          busStops: [{ x: 0, z: AT, heading: 1.57, shelter: true, bench: false, bin: false }],
        },
      },
    ],
  ])("rolls through a %s with one break, little loss of speed and no harm", (kind, scene) => {
    const field = world(scene);
    const free = drive(world({}), tank, 40);
    const { car, health, events, slowest } = drive(field, tank, 40);
    expect(field.breaks.map((one) => one.kind)).toEqual([kind]);
    expect(car.z).toBeGreaterThan(AT + tank.length / 2);
    expect(slowest).toBeGreaterThan(0.93 * free.slowest);
    expect(health).toBe(100);
    expect(events).toEqual([]);
    // What stands is out of the way of the whole hull.
    const inTheGap = { x: 0, z: AT, heading: 0, speed: 0, steerAngle: 0 };
    expect(isBlocked(field.grid, inTheGap, tank)).toBe(false);
  });

  it("opens a fence as wide as the hull with some room, and the rest stands", () => {
    const field = world({ street: { fences: [across(-20, 20)] } });
    drive(field, tank, 40);
    const { from, to } = field.breaks[0]?.barrier ?? { from: [0, 0], to: [0, 0] };
    expect(from[0]).toBeCloseTo(-(tank.width + 0.8) / 2, 6);
    expect(to[0]).toBeCloseTo((tank.width + 0.8) / 2, 6);
  });

  it("fells a big tree from 8.7 km/h; slower it holds and stops even the tank", () => {
    const near = (kmh: number) => {
      const field = world({ trees: [{ ...tree(16), z: tank.length / 2 + 0.3 }] });
      return { ...drive(field, tank, kmh, 12), breaks: field.breaks.length };
    };
    expect(near(9)).toMatchObject({ breaks: 1 });
    const held = near(7.5);
    expect(held.breaks).toBe(0);
    expect(held.car.z).toBeLessThan(0.1);
  });

  it("a house stops it, also right behind a hedge", () => {
    const house = [
      [-9, AT + 1],
      [9, AT + 1],
      [9, AT + 9],
      [-9, AT + 9],
    ] as const;
    const field = world({
      grid: createCarCollisionGrid([house]),
      street: { hedges: [across(-20, 20)] },
    });
    const { car, health, events } = drive(field, tank, 55, 240);
    expect(field.breaks.map(({ kind }) => kind)).toEqual(["hedge"]);
    expect(car.z).toBeLessThan(AT + 1 - tank.length / 2 + 0.001);
    expect(events[0]).toMatchObject({ type: "crash", crash: { kind: "building" } });
    // Armour: 15 % of the damage of a car.
    expect(health).toBeGreaterThan(95);
    expect(health).toBeLessThan(100);
  });
});

describe("the buggy and the red car", () => {
  it("the buggy needs 77 km/h for a big tree, the red car 60", () => {
    const at = (spec: VehicleSpec, kmh: number) => {
      const field = world({ trees: [{ ...tree(16, 0), z: spec.length / 2 + 0.5 }] });
      const { car } = drive(field, spec, kmh, 10);
      return { broke: field.breaks.length, passed: car.z > 0.5 };
    };
    expect(at(buggy, 70)).toEqual({ broke: 0, passed: false });
    expect(at(buggy, 78)).toEqual({ broke: 1, passed: true });
    expect(at(redHatchback, 58)).toEqual({ broke: 0, passed: false });
    expect(at(redHatchback, 62)).toEqual({ broke: 1, passed: true });
  });

  it("a break costs the light buggy more health and speed than the red car", () => {
    const after = (spec: VehicleSpec) => drive(world({ trees: [tree(6, 0)] }), spec, 80, 60);
    const [light, red] = [after(buggy), after(redHatchback)];
    expect(light.health).toBeLessThan(red.health);
    expect(red.health).toBeLessThan(100);
    expect(light.slowest).toBeLessThan(red.slowest);
  });
});

describe("what the tank crushes", () => {
  it("gives a new grid, so that the police see the way at once", () => {
    const grid = withPosts(withParkedCars(createCarCollisionGrid([]), [[0, AT, 0]]), [
      { x: 1, z: AT + 6, radius: 0.07 },
    ]);
    const field = world({ grid });
    const before = field.grid;
    const [car, post] = [
      { x: 0, z: AT, heading: 0 },
      { x: 1, z: AT + 6, heading: 0 },
    ];
    // The police remember what they saw in a grid (police/space.ts).
    for (const place of [car, post]) expect(clearOfWalls(field.grid, place, 0)).toBe(false);
    const { events, health } = drive(field, tank, 40, 200);
    expect(events).toMatchObject([
      { type: "crush", kind: "parked" },
      { type: "crush", kind: "post" },
    ]);
    expect(health).toBe(100);
    expect(field.breaks).toEqual([]);
    expect(field.grid).not.toBe(before);
    for (const place of [car, post]) expect(clearOfWalls(field.grid, place, 0)).toBe(true);
  });
});

describe("a tank put on something (the vehicle menu)", () => {
  const scene = () =>
    world({
      street: {
        fences: [
          {
            p: [
              [0.5, -30],
              [0.5, 30],
            ],
            h: 1,
          },
        ],
        bins: [[-1, 2]],
      },
      trees: [{ x: -1, z: -2, height: 14 }],
    });
  const standing = { ...spawn, speed: 0, steerAngle: 0 };

  it("may stand there, unlike the other vehicles and unlike on a house", () => {
    const field = scene();
    expect(isBlocked(field.grid, standing, tank, field.gives)).toBe(false);
    expect(isBlocked(field.grid, standing, redHatchback)).toBe(true);
    const house = [
      [1, -5],
      [9, -5],
      [9, 5],
      [1, 5],
    ] as const;
    const beside = world({ grid: createCarCollisionGrid([house]) });
    expect(isBlocked(beside.grid, standing, tank, beside.gives)).toBe(true);
    expect(isBlocked(beside.grid, standing, buggy, beside.gives)).toBe(false);
    // The house holds the weight of the tank too.
    drive(beside, tank, 0, 1);
    expect(beside.breaks).toEqual([]);
    expect(isBlocked(beside.grid, standing, tank, beside.gives)).toBe(true);
  });

  it("breaks what is under it with its weight, once; the fence far ahead stands", () => {
    const field = scene();
    const { car, health } = drive(field, tank, 0, 1);
    expect(car.z).toBeCloseTo(0, 1);
    expect(health).toBe(100);
    expect(new Set(field.breaks.map(({ kind }) => kind))).toEqual(
      new Set(["fence", "bin", "bigTree"]),
    );
    expect(isBlocked(field.grid, standing, tank)).toBe(false);
    // Far ahead the fence stands, and nothing breaks twice.
    expect(isBlocked(field.grid, { ...standing, z: 20 }, tank)).toBe(true);
  });
});
