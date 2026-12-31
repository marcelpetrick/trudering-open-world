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
import { bicycle } from "../../../src/car/bicycleSpec";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback, tank, VEHICLES, type VehicleSpec } from "../../../src/car/spec";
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
function drive(
  field: ReturnType<typeof world>,
  spec: VehicleSpec,
  kmh: number,
  ticks = 150,
  input: (tick: number) => CarInput = () => gas,
) {
  let session = newCarSession(spawn);
  session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
  const events: CarEvent[] = [];
  let slowest = Infinity;
  for (let tick = 0; tick < ticks; tick++) {
    const step = stepCarSession(session, input(tick), field.grid, {
      spawn,
      spec,
      breaks: (obstacle, contact, car, earlier, { mass, width }) =>
        field.strike(obstacle, contact, { ...car, mass, width }, earlier),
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

  it("fells a big tree at once from 7.2 km/h; slower the tree holds at first", () => {
    const near = (kmh: number) => {
      const field = world({ trees: [{ ...tree(16), z: tank.length / 2 + 0.3 }] });
      return { ...drive(field, tank, kmh, 12), breaks: field.breaks.length };
    };
    expect(near(7.6)).toMatchObject({ breaks: 1 });
    const held = near(6);
    expect(held.breaks).toBe(0);
    expect(held.car.z).toBeLessThan(0.1);
  });

  describe("pushing at full throttle against what held", () => {
    /** A big tree 5 cm before the bow, or behind the tail. */
    const close = (side = 1) =>
      world({ trees: [{ ...tree(16), z: side * (tank.length / 2 + 0.25 + 0.05) }] });
    const back: CarInput = { ...gas, throttle: -1 };
    /** The tick in which the tree fell; the tank touches it within the first 20. */
    const falls = (spec: VehicleSpec, input?: (tick: number) => CarInput, side?: number) => {
      const field = close(side);
      for (let ticks = 10; ticks <= 400; ticks += 5) {
        const probe = close(side);
        const { health } = drive(probe, spec, 0, ticks, input);
        if (probe.breaks.length > 0)
          return { ticks, health, kinds: probe.breaks.map((b) => b.kind) };
      }
      return { ticks: undefined, broken: field.breaks.length };
    };

    it("presses a big tree over from standing in about 1.5 s, forwards and backwards", () => {
      for (const [input, side] of [
        [() => gas, 1],
        [() => back, -1],
      ] as const) {
        const { ticks, health, kinds } = falls(tank, input, side);
        expect(ticks).toBeGreaterThan(90);
        expect(ticks).toBeLessThanOrEqual(130);
        expect(kinds).toEqual(["bigTree"]);
        expect(health).toBe(100);
      }
      const field = close();
      expect(drive(field, tank, 0, 400).car.z).toBeGreaterThan(5);
      // It tips over slowly.
      expect(field.breaks[0]?.speed).toBeLessThan(3);
    });

    it("starts again when the driver lets go, and never does it for the other vehicles", () => {
      const pauses = (tick: number) => (tick % 60 < 50 ? gas : { ...gas, throttle: 0 });
      expect(falls(tank, pauses).ticks).toBeUndefined();
      expect(falls(buggy).ticks).toBeUndefined();
      expect(falls(redHatchback).ticks).toBeUndefined();
    });

    it("never moves a house", () => {
      const front = tank.length / 2 + 0.05;
      const house = [
        [-9, front],
        [9, front],
        [9, front + 8],
        [-9, front + 8],
      ] as const;
      const field = world({ grid: createCarCollisionGrid([house]) });
      const { car } = drive(field, tank, 0, 400);
      expect(car.z).toBeLessThan(0.051);
      expect(field.breaks).toEqual([]);
    });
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
  it("the buggy needs 64 km/h for a big tree, the red car 50", () => {
    const at = (spec: VehicleSpec, kmh: number) => {
      const field = world({ trees: [{ ...tree(16, 0), z: spec.length / 2 + 0.5 }] });
      const { car } = drive(field, spec, kmh, 10);
      return { broke: field.breaks.length, passed: car.z > 0.5 };
    };
    expect(at(buggy, 61)).toEqual({ broke: 0, passed: false });
    expect(at(buggy, 66)).toEqual({ broke: 1, passed: true });
    expect(at(redHatchback, 48)).toEqual({ broke: 0, passed: false });
    expect(at(redHatchback, 52)).toEqual({ broke: 1, passed: true });
  });

  it("a break costs the light buggy more health and speed than the red car", () => {
    const after = (spec: VehicleSpec) => drive(world({ trees: [tree(6, 0)] }), spec, 80, 60);
    const [light, red] = [after(buggy), after(redHatchback)];
    expect(light.health).toBeLessThan(red.health);
    expect(red.health).toBeLessThan(100);
    expect(light.slowest).toBeLessThan(red.slowest);
  });
});

describe("REQ-059 hedges and fences fall at a small bump (owner, 2026-12-31)", () => {
  const cars = VEHICLES.filter(({ soft }) => !soft);
  /** The vehicle and a line this far (m) before its bumper, `side` -1 for behind its tail. */
  const bump = (
    kind: "hedges" | "fences",
    spec: VehicleSpec,
    room: number,
    side = 1,
    more = {},
  ) => {
    const z = side * (spec.length / 2 + room + (kind === "hedges" ? 0.4 : 0.025));
    const p = [
      [-20, z],
      [20, z],
    ] as const;
    return world({ street: { [kind]: [{ p, h: 1.2, ...more }] } });
  };
  const roll: CarInput = { ...gas, throttle: 0 };
  const cases = (["hedges", "fences"] as const).flatMap((kind) =>
    cars.flatMap((spec) => ([1, -1] as const).map((side) => [kind, spec.id, side, spec] as const)),
  );

  it.each(cases)("%s: a bump of the %s at 3 km/h is enough (way %d)", (kind, _, side, spec) => {
    const field = bump(kind, spec, 0.05, side);
    const { health } = drive(field, spec, side * 3, 20, () => roll);
    expect(field.breaks.map((one) => one.kind)).toEqual([kind.slice(0, -1)]);
    expect(health).toBe(100);
  });

  it.each(cases)("%s: the %s pushes through from standing (way %d)", (kind, _, side, spec) => {
    const field = bump(kind, spec, 0, side);
    const { car, health } = drive(field, spec, 0, 240, () => ({ ...gas, throttle: side }));
    expect(field.breaks.map((one) => one.kind)).toEqual([kind.slice(0, -1)]);
    expect(side * car.z).toBeGreaterThan(1);
    expect(health).toBe(100);
  });

  it("holds a car that only rolls against it, slower than 2 km/h, and for a moment", () => {
    for (const kind of ["hedges", "fences"] as const) {
      const field = bump(kind, redHatchback, 0.01);
      const { car } = drive(field, redHatchback, 1.9, 60, () => roll);
      expect(field.breaks).toEqual([]);
      expect(car.speed).toBe(0);
    }
  });

  it.each(cases.filter(([, , side]) => side === 1))(
    "%s: at 30 km/h the %s keeps at least 90 %% of its speed",
    (kind, _, side, spec) => {
      const field = bump(kind, spec, 0.5, side);
      const { slowest, health } = drive(field, spec, 30, 12, () => roll);
      expect(field.breaks).toHaveLength(1);
      expect(slowest).toBeGreaterThan(27);
      expect(health).toBe(100);
    },
  );

  it.each([1, 2, 3, 5, 10])(
    "a graze at 30 km/h, %d degrees off the line, costs little speed",
    (degrees) => {
      const slope = (degrees * Math.PI) / 180;
      for (const spec of cars) {
        // The line begins beside the vehicle and comes slowly nearer.
        const beside = spec.width / 2 + 0.7 + (spec.length / 2) * Math.tan(slope);
        const at = (z: number) => [beside - z * Math.tan(slope), z] as const;
        const line = { p: [at(-10), at(90)], h: 1.2 };
        for (const kind of ["hedges", "fences"] as const) {
          const field = world({ street: { [kind]: [line] } });
          let session = newCarSession(spawn);
          session = { ...session, car: { ...session.car, speed: 30 / 3.6 } };
          let share = 1;
          for (let tick = 0; tick < 1200 && field.breaks.length === 0; tick++) {
            const before = session.car.speed;
            ({ session } = stepCarSession(session, { ...gas, throttle: 0.2 }, field.grid, {
              spawn,
              spec,
              breaks: (obstacle, contact, car, earlier, { mass, width }) =>
                field.strike(obstacle, contact, { ...car, mass, width }, earlier),
            }));
            field.step(1 / 60);
            if (session.car.speed < 0.985 * before) share *= session.car.speed / before;
          }
          expect(field.breaks).toHaveLength(1);
          expect(share).toBeGreaterThan(0.9);
        }
      }
    },
  );

  it("costs no health at any speed: a hedge nothing at all, a fence at most a scratch", () => {
    for (const spec of cars)
      for (const kmh of [10, 50, 100, 190]) {
        const after = (kind: "hedges" | "fences") => drive(bump(kind, spec, 0.5), spec, kmh, 20);
        for (const kind of ["hedges", "fences"] as const)
          expect(after(kind)).toMatchObject({ health: 100, events: [] });
      }
  });

  it("the railing of a bridge keeps its 15 km/h, however long a car pushes", () => {
    const railing = () => bump("fences", redHatchback, 0.2, 1, { h: 1.1, rail: true });
    const pushed = railing();
    drive(pushed, redHatchback, 0, 240);
    expect(pushed.breaks).toEqual([]);
    const slow = railing();
    drive(slow, redHatchback, 14, 30, () => roll);
    expect(slow.breaks).toEqual([]);
    const fast = railing();
    drive(fast, redHatchback, 16, 30, () => roll);
    expect(fast.breaks).toHaveLength(1);
  });
});

describe("REQ-059 a hedge at 10 km/h", () => {
  /** Drives at a steady speed into a hedge that begins 30 cm before it, straight or at an angle. */
  const roll = (spec: VehicleSpec, kmh: number, degrees = 0, ticks = 600) => {
    const angle = (degrees * Math.PI) / 180;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const reach = (spec.length / 2) * cos + (spec.width / 2) * sin;
    const near = reach + 0.4 + 0.3;
    /** A point of the hedge; the vehicle drives along +z. */
    const at = (along: number) => [along * cos - near * sin, along * sin + near * cos] as const;
    const field = world({ street: { hedges: [{ p: [at(-20), at(20)], h: 1.2 }] } });
    let session = newCarSession(spawn);
    session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
    let slowest = Infinity;
    for (let tick = 0; tick < ticks; tick++) {
      const throttle = session.car.speed * 3.6 < kmh ? 0.3 : 0;
      ({ session } = stepCarSession(session, { ...gas, throttle }, field.grid, {
        spawn,
        spec,
        breaks: (obstacle, contact, car, earlier, { mass, width }) =>
          field.strike(obstacle, contact, { ...car, mass, width }, earlier),
      }));
      field.step(1 / 60);
      slowest = Math.min(slowest, session.car.speed * 3.6);
    }
    // How far its middle came across the line of the hedge.
    const behind = session.car.z * cos - session.car.x * sin - near;
    return {
      kinds: field.breaks.map(({ kind }) => kind),
      speed: (field.breaks[0]?.speed ?? 0) * 3.6,
      passed: behind > reach,
      health: session.damage.health,
      slowest,
    };
  };

  const breaking = VEHICLES.filter(({ soft }) => !soft);

  it.each(
    breaking.flatMap((spec) => [0, 30, 45].map((degrees) => [spec.id, degrees, spec] as const)),
  )("the %s passes at %d degrees off the square way, and loses no health", (_, degrees, spec) => {
    const { kinds, speed, passed, health, slowest } = roll(spec, 10, degrees);
    expect(new Set(kinds)).toEqual(new Set(["hedge"]));
    // The first contact tears it: nothing has slowed the vehicle before.
    expect(speed).toBeGreaterThan(9.7 * Math.cos((degrees * Math.PI) / 180));
    expect(passed).toBe(true);
    expect(health).toBe(100);
    expect(slowest).toBeGreaterThan(7.5);
  });

  it.each([12, 20, 40, 60])("each of them passes at %d km/h too", (kmh) => {
    for (const spec of breaking) expect(roll(spec, kmh)).toMatchObject({ passed: true });
  });

  it.each([0, 30, 45, 70])(
    "the red car and the buggy pass at 3 km/h, %d degrees off",
    (degrees) => {
      for (const spec of [redHatchback, buggy])
        expect(roll(spec, 3, degrees, 1200)).toMatchObject({ passed: true, health: 100 });
    },
  );
});

describe("the school bus (REQ-090)", () => {
  it("tears a hedge and drives on, but no big tree gives way below 14 km/h", () => {
    const field = world({ street: { hedges: [across(-20, 20)] } });
    const { car, health } = drive(field, bus, 40, 200);
    expect(field.breaks.map(({ kind }) => kind)).toEqual(["hedge"]);
    expect(car.z).toBeGreaterThan(AT + bus.length / 2);
    expect(health).toBe(100);
    const near = (kmh: number) => {
      const wood = world({ trees: [{ ...tree(16, 0), z: bus.length / 2 + 0.5 }] });
      drive(wood, bus, kmh, 12);
      return wood.breaks.length;
    };
    expect([near(10), near(30)]).toEqual([0, 1]);
  });
});

describe("the bicycle (REQ-093)", () => {
  it.each<[string, Parameters<typeof world>[0]]>([
    ["fence", { street: { fences: [across(-20, 20)] } }],
    ["young tree", { trees: [tree(3, 0)] }],
    ["big tree", { trees: [tree(16, 0)] }],
    ["bin", { street: { bins: [[0, AT]] } }],
    ["post", { grid: withPosts(createCarCollisionGrid([]), [{ x: 0, z: AT, radius: 0.07 }]) }],
    [
      "parked car",
      {
        grid: withParkedCars(createCarCollisionGrid([]), [[0, AT, 0]]),
        street: { parkedCars: [[0, AT, 0]] },
      },
    ],
  ])("is stopped by a %s at full speed, breaks nothing and is not hurt", (_, scene) => {
    // 35 km/h is its speed with the boost (REQ-085).
    for (const kmh of [22, 35]) {
      const field = world(scene);
      const { car, health, slowest, events } = drive(field, bicycle, kmh, 240);
      expect(field.breaks).toEqual([]);
      expect(events).toEqual([]);
      expect(car.z).toBeLessThan(AT);
      expect(slowest).toBeLessThan(5);
      expect(health).toBe(100);
    }
  });
});

describe("the bicycle at a hedge (owner, 2026-12-31)", () => {
  const hedge = () => world({ street: { hedges: [across(-20, 20)] } });

  it.each([3, 22, 35])("rides through at %d km/h without a bump", (kmh) => {
    const field = hedge();
    const input = { ...gas, throttle: 1 };
    let session = newCarSession({ ...spawn, z: AT - 3 });
    session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
    let lost = 0;
    for (let tick = 0; tick < 300; tick++) {
      const before = session.car.speed;
      ({ session } = stepCarSession(session, input, field.grid, {
        spawn,
        spec: bicycle,
        breaks: (obstacle, contact, car, earlier, { mass, width }) =>
          field.strike(obstacle, contact, { ...car, mass, width }, earlier),
      }));
      lost = Math.max(lost, before - session.car.speed);
    }
    expect(field.breaks.map(({ kind }) => kind)).toEqual(["hedge"]);
    expect(session.car.z).toBeGreaterThan(AT + 2);
    expect(session.damage.health).toBe(100);
    // From 1.5 m/s on its rider stands still for a second (pedal.ts).
    expect(lost).toBeLessThan(1.5);
  });

  it("pushes through from standing, and stops at a fence behind the hedge", () => {
    const near = bicycle.length / 2 + 0.4;
    const line = (z: number) => ({
      p: [
        [-20, z],
        [20, z],
      ] as const,
      h: 1.2,
    });
    const field = world({ street: { hedges: [line(near)], fences: [line(near + 1)] } });
    const { car } = drive(field, bicycle, 0, 300);
    expect(field.breaks.map(({ kind }) => kind)).toEqual(["hedge"]);
    expect(car.z).toBeGreaterThan(0.5);
    expect(car.z + bicycle.length / 2).toBeLessThan(near + 1);
  });
});

describe("a bicycle that is faster than its rider can pedal (REQ-093)", () => {
  // Down a hill it comes to a speed at which a thing would give way to its small mass (A-78).
  it.each<[string, Parameters<typeof world>[0]]>([
    ["fence", { street: { fences: [across(-20, 20)] } }],
    ["bin", { street: { bins: [[0, AT]] } }],
  ])("still does not break a %s", (_, scene) => {
    const field = world(scene);
    const { car, health } = drive(field, bicycle, 90, 240);
    expect(field.breaks).toEqual([]);
    expect(car.z).toBeLessThan(AT);
    expect(health).toBe(100);
  });
});

describe("what the tank crushes", () => {
  it("gives a new grid, so that the police see the way at once", () => {
    const grid = withPosts(withParkedCars(createCarCollisionGrid([]), [[0, AT, 0]]), [
      { x: 1, z: AT + 6, radius: 0.07 },
    ]);
    const field = world({ grid, street: { parkedCars: [[0, AT, 0]] } });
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
