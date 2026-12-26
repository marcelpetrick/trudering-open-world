// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: a thrown car breaks what it is fast enough for, and shoves parked cars (A-57).
import { describe, expect, it, vi } from "vitest";
import type { Breaks } from "../../../src/car/breakThrough";
import { createCarCollisionGrid, withPosts } from "../../../src/car/collision";
import { CAR_LENGTH } from "../../../src/car/spec";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { FLIGHT_STEP, createBody, stepBody, type FlightEvent } from "../../../src/cars/flight";
import { wreckGrid } from "../../../src/npc/wreckGrid";
import { createBreakables, type Breakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";

const HOUSE = [
  [-20, 10],
  [20, 10],
  [20, 30],
  [-20, 30],
] as [number, number][];
const van = CAR_SHAPES[3] as (typeof CAR_SHAPES)[number];
const box = (z: number) => ({
  ...{ x: 0, z, heading: 0 },
  ...{ halfLength: van.length / 2, halfWidth: van.width / 2 },
});

/** A van that rolls north from the origin through the field for 3 s. */
function flyAt(field: Breakables, kmh: number) {
  const breaks: Breaks = (item, contact, car, earlier, size) =>
    field.strike(item, contact, { ...car, ...size }, earlier);
  const body = createBody({ x: 0, z: 0, heading: 0, speed: kmh / 3.6 }, van, 0);
  const world = { groundAt: () => 0, wall: wreckGrid(() => field.grid, breaks) };
  const hits: FlightEvent[] = [];
  for (let t = 0; t < 3; t += FLIGHT_STEP) {
    hits.push(...stepBody(body, world).filter(({ kind }) => kind === "wall"));
    field.step(FLIGHT_STEP);
  }
  return { body, hits };
}

describe("REQ-068 the way of a thrown car through the grid", () => {
  it("stops the outline of the car itself, here a van, in front of a house", () => {
    const house = createCarCollisionGrid([HOUSE]);
    const wall = wreckGrid(() => house);
    expect(wall(box(0), box(2))).toBeUndefined();
    const stop = wall(box(0), box(9));
    expect(stop?.z).toBeCloseTo(10 - van.length / 2, 1);
    expect(stop?.normal[1]).toBeCloseTo(-1, 9);
    expect(stop).not.toHaveProperty("strike");
  });

  it("leaves a post to the rule of the posts", () => {
    const grid = withPosts(createCarCollisionGrid([]), [{ x: 0, z: 6, radius: 0.07 }]);
    const stop = wreckGrid(() => grid, vi.fn())(box(0), box(5));
    expect(stop?.post?.[1]).toBeCloseTo(6 - 0.07, 6);
    expect(stop).not.toHaveProperty("strike");
  });

  it("strikes anything else with the way, the mass and the width of the car", () => {
    const house = createCarCollisionGrid([HOUSE]);
    const breaks = vi.fn<Breaks>(() => ({ keep: 0.5, impact: 3 }));
    const stop = wreckGrid(() => house, breaks)(box(0), box(9));
    const body = { ...createBody({ x: 0, z: 0, heading: 0, speed: 0 }, van, 0), vx: 6, vz: 8 };
    expect(stop?.strike?.(body, 8)).toEqual({ keep: 0.5, impact: 3 });
    const [obstacle, contact, car, earlier, vehicle] = breaks.mock.calls[0] as Parameters<Breaks>;
    expect(obstacle).toBe([...house.cells.values()][0]?.[0]);
    expect(contact).toMatchObject({ impactSpeed: 8, point: stop?.point });
    expect([car.heading, car.speed, earlier]).toEqual([Math.atan2(6, 8), 10, 1]);
    expect(vehicle).toEqual({ mass: 1950, width: van.width });
  });

  it("shoves a parked car along in a hard hit and stops at it in a soft one", () => {
    const run = (kmh: number) => {
      const street = { ...emptyStreetLife(), parkedCars: [[0, 8, 0] as const] };
      const grid = withParkedCars(createCarCollisionGrid([]), street.parkedCars);
      const field = createBreakables({ grid, street, trees: [], groundAt: () => 0 });
      const { body } = flyAt(field, kmh);
      return { z: body.z, breaks: field.breaks, parked: field.parkedCars()[0]?.z };
    };
    const soft = run(20);
    expect([soft.breaks.length, soft.parked]).toEqual([0, 8]);
    const hard = run(60);
    expect(hard.breaks.map(({ kind, parked }) => [kind, parked])).toEqual([["parkedCar", 0]]);
    expect(hard.parked).toBeGreaterThan(8.5);
  });

  it("drives on through a tree that breaks and stops at one that holds", () => {
    const run = (kmh: number) => {
      const trees = [{ x: 0, z: 8, height: 6 }];
      const grid = createCarCollisionGrid([], [{ x: 0, z: 8, radius: 0.2 }]);
      const street = emptyStreetLife();
      const field = createBreakables({ grid, trees, street, groundAt: () => 0 });
      const { body, hits } = flyAt(field, kmh);
      return { z: body.z, breaks: field.breaks, hits };
    };
    const slow = run(30);
    expect(slow.breaks).toHaveLength(0);
    expect(slow.z).toBeLessThan(8 - 0.2 - van.length / 2);
    const fast = run(70);
    expect(fast.breaks).toHaveLength(1);
    expect(fast.z).toBeGreaterThan(8);
    // One event at the trunk, as strong as the tree and not as a house.
    expect(fast.hits).toHaveLength(1);
    expect(fast.hits[0]?.z).toBeCloseTo(7.8, 2);
    expect(fast.hits[0]?.speed).toBe(fast.breaks[0]?.impact);
    expect(fast.hits[0]?.speed).toBeLessThan(fast.breaks[0]?.speed as number);
  });

  it("takes a pose without a size as the red car", () => {
    const house = createCarCollisionGrid([HOUSE]);
    const pose = (z: number) => ({ x: 0, z, heading: 0 });
    expect(wreckGrid(() => house)(pose(0), pose(9))?.z).toBeCloseTo(10 - CAR_LENGTH / 2, 1);
  });
});
