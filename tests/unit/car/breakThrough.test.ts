// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: the car drives on through what gives way, and the next thing still counts.
import { describe, expect, test } from "vitest";
import {
  createCarCollisionGrid,
  withPosts,
  type CarCollisionGrid,
  type CrashContact,
} from "../../../src/car/collision";
import { POST_KEEP } from "../../../src/cars/collision";
import { impactCost } from "../../../src/car/damage";
import { MAX_BREAKS } from "../../../src/car/breakThrough";
import type { CarInput, CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession, type CarEvent } from "../../../src/car/session";

const spawn = { x: 0, z: 0, heading: 0 };
const idle: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };
const bar = (z: number) =>
  [
    [-5, z],
    [5, z],
    [5, z + 0.05],
    [-5, z + 0.05],
  ] as const;

const HOUSE = [
  [-5, 40],
  [5, 40],
  [5, 50],
  [-5, 50],
] as const;

type Cells = Map<string, readonly object[]>;
/** Fences at the given places and a house front at z = 40; a hit takes a fence out of the grid. */
function street(fences: readonly number[], impact = 0) {
  const cells: Cells = new Map();
  const add = (grid: CarCollisionGrid) => {
    for (const [key, items] of grid.cells) cells.set(key, [...(cells.get(key) ?? []), ...items]);
  };
  add(createCarCollisionGrid([HOUSE]));
  add(createCarCollisionGrid(fences.map(bar), [], 12, "fence"));
  const grid = { cells, cellSize: 12 } as unknown as CarCollisionGrid;
  const hits: { contact: CrashContact; car: CarState; earlier: number }[] = [];
  const breaks = (obstacle: object, contact: CrashContact, car: CarState, earlier: number) => {
    if (contact.kind !== "fence") return undefined;
    hits.push({ contact, car, earlier });
    for (const [key, items] of cells)
      cells.set(
        key,
        items.filter((item) => item !== obstacle),
      );
    return { keep: 0.9, impact };
  };
  return { grid, breaks, hits };
}

function drive(world: ReturnType<typeof street>, kmh: number, ticks: number, damage = true) {
  let session = {
    ...newCarSession(spawn),
    car: { ...spawn, speed: kmh / 3.6, steerAngle: 0 } as CarState,
  };
  const events: CarEvent[] = [];
  for (let tick = 0; tick < ticks; tick++) {
    const step = stepCarSession(session, idle, world.grid, { spawn, breaks: world.breaks, damage });
    session = step.session;
    events.push(...step.events);
  }
  return { session, events };
}

describe("driving through what breaks", () => {
  test("two fences 0.2 s apart both give way and take their share of the speed", () => {
    const world = street([6, 9]);
    const { session, events } = drive(world, 60, 60);
    // The same drive on a free road: without throttle the engine brakes the car a little.
    const free = drive(street([]), 60, 60).session.car;
    expect(session.car.z).toBeGreaterThan(12);
    expect(session.car.z).toBeLessThan(free.z);
    expect(world.hits).toHaveLength(2);
    expect(session.car.speed / free.speed).toBeCloseTo(0.81, 1);
    expect(session.car.speed).toBeLessThan(free.speed * 0.83);
    expect(events).toEqual([]);
    expect(session.damage.health).toBe(100);
  });

  test("a house behind a fence costs its full health, inside the second of the cooldown", () => {
    const { session, events } = drive(street([36.5], 20 / 3.6), 100, 90);
    const crashes = events.flatMap((event) => (event.type === "crash" ? [event.crash] : []));
    expect(crashes.map(({ kind }) => kind)).toEqual(["fence", "building"]);
    expect(crashes[0]).toMatchObject({ cost: impactCost(20), health: 100 - impactCost(20) });
    const house = crashes[1];
    expect(house?.cost).toBe(impactCost((house?.impactSpeed ?? 0) * 3.6));
    expect(house?.cost).toBeGreaterThan(20);
    expect(session.car.z).toBeLessThan(40 - 2);
    expect(session.damage.health).toBe(100 - impactCost(20) - (house?.cost ?? 0));
  });

  test("a fence costs nothing with car damage off, and the car still drives through", () => {
    const world = street([6], 60 / 3.6);
    const { session, events } = drive(world, 60, 30, false);
    expect(world.hits).toHaveLength(1);
    expect(session.car.z).toBeGreaterThan(7);
    expect(events).toMatchObject([{ type: "crash", crash: { cost: 0, health: 100 } }]);
    expect(session.damage).toMatchObject({ health: 100 });
    expect(session.damage.wear).toBeUndefined();
  });

  test("the car explodes at the first hit that takes the last health", () => {
    // Both fences stand in the way of one step at 180 km/h.
    const { session, events } = drive(street([3, 3.2], 180 / 3.6), 180, 5);
    expect(events.map(({ type }) => type)).toEqual(["crash", "explode"]);
    expect(session.wreck).toBeGreaterThan(0);
    expect(session.car.speed).toBe(0);
  });

  test("tells the later one in a step what the earlier ones took", () => {
    const world = street([3, 3.2]);
    drive(world, 180, 4);
    expect(world.hits.map(({ earlier }) => earlier)).toEqual([1, 0.9]);
    const [first, second] = world.hits;
    expect((second?.car.speed ?? 0) / (first?.car.speed ?? 1)).toBeCloseTo(0.9, 9);
    expect((second?.contact.impactSpeed ?? 0) / (first?.contact.impactSpeed ?? 1)).toBeCloseTo(
      0.9,
      2,
    );
    expect(first?.contact.normal[1]).toBeCloseTo(-1, 9);
  });

  test("the seventh one in a step stops the car for that step", () => {
    expect(MAX_BREAKS).toBe(6);
    const world = street([2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7]);
    const one = drive(world, 190, 1);
    expect(world.hits).toHaveLength(6);
    expect(one.session.car.z).toBeLessThan(2.7 - 2.05 + 0.001);
  });

  test("a fence right behind a post gives way too, and the post takes only its own share", () => {
    const world = street([6]);
    // The step moves the bumper from 5.75 m to 6.02 m: past the post and into the fence.
    const posts = [{ x: 0, z: 5.9, radius: 0.1 }];
    const withPost = withPosts(world.grid, posts);
    let session = {
      ...newCarSession(spawn),
      car: { ...spawn, z: 3.7, speed: 60 / 3.6, steerAngle: 0 } as CarState,
    };
    const step = stepCarSession(session, idle, withPost, {
      spawn,
      breaks: (obstacle, contact, car, earlier) => {
        const gave = world.breaks(obstacle, contact, car, earlier);
        // The rule edits the first grid; the one with the post has cells of its own.
        for (const [key, items] of withPost.cells)
          if (gave)
            (withPost.cells as unknown as Cells).set(
              key,
              items.filter((item) => item !== obstacle),
            );
        return gave;
      },
    });
    session = step.session;
    expect(world.hits).toHaveLength(1);
    expect(step.events).toMatchObject([{ type: "crash", crash: { kind: "post" } }]);
    expect(session.car.speed * 3.6).toBeGreaterThan(60 * 0.9 * POST_KEEP - 1);
    expect(session.car.speed * 3.6).toBeLessThan(60 * 0.9 * POST_KEEP);
  });

  test("every obstacle holds without the rule", () => {
    const { grid } = street([6]);
    let session = {
      ...newCarSession(spawn),
      car: { ...spawn, speed: 60 / 3.6, steerAngle: 0 } as CarState,
    };
    for (let tick = 0; tick < 40; tick++)
      session = stepCarSession(session, idle, grid, { spawn }).session;
    expect(session.car.z).toBeLessThan(6 - 2);
  });
});
