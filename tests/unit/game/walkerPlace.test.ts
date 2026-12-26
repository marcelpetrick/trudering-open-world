// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066, REQ-068, REQ-080: the walker meets every car where it is now, and is put somewhere whole.
import { describe, expect, it, vi } from "vitest";
import { redHatchback, tank } from "../../../src/car/spec";
import { createBodies, type BodySources, type OwnVehicle } from "../../../src/game/bodies";
import { createCollider, type Point } from "../../../src/game/collision";
import { distanceToCar } from "../../../src/game/mode";
import {
  RADIUS,
  blendWalker,
  spawnWalker,
  stepWalker,
  type WalkerState,
  type WalkerWorld,
} from "../../../src/game/walker";
import { createWalkerWorld, standWalker } from "../../../src/game/walkerPlace";
import { circleOutOfBox } from "../../../src/cars/collision";
import type { PicnicState } from "../../../src/picnic/state";
import { NOTHING } from "./nothing";

const site = { x: 0, z: 0, yaw: 0, ground: () => 0 };
const picnic: PicnicState = { phase: "sitting", tick: 0, site, pourOnPack: 0 };
const box = { x: 0, z: 0, heading: 0, halfLength: 2, halfWidth: 1 };
const FAR: OwnVehicle = { car: { x: 90, z: 0, heading: 0, speed: 0 }, spec: redHatchback };

function setup(first: OwnVehicle = FAR, things: Partial<BodySources> = {}) {
  const now = { vehicle: first };
  const vehicle = () => now.vehicle;
  const observe = vi.fn();
  const world = createWalkerWorld({
    collider: createCollider([], []),
    contains: (x) => x < 100,
    heightAt: (x) => x / 10,
    ...{ vehicle, observe },
    bodiesNow: createBodies({ ...NOTHING, vehicle, ...things }),
  });
  /** Walks from x = -5 along z = 0 towards +x for 10 s. */
  const walk = () => {
    let walker = spawnWalker(-5, 0, Math.PI / 2, world);
    for (let step = 0; step < 600; step++)
      walker = stepWalker(walker, { forward: 1, strafe: 0, run: false }, Math.PI / 2, world);
    return walker.x;
  };
  return { world, now, observe, walk };
}

describe("the world of the walker", () => {
  it("reads the vehicle of the player as it is now: its place and its size", () => {
    const { walk, now, world } = setup({ ...FAR, car: { ...FAR.car, x: 0 } });
    expect(walk()).toBeCloseTo(-redHatchback.width / 2 - RADIUS, 2);
    // It drives away: nothing stands there any more, without a word to the walker.
    now.vehicle = FAR;
    expect(walk()).toBeGreaterThan(5);
    // It comes back as a tank.
    now.vehicle = { spec: tank, car: { ...FAR.car, x: 0 } };
    expect(walk()).toBeCloseTo(-tank.width / 2 - RADIUS, 2);
    // Another vehicle at the same place.
    now.vehicle = { ...now.vehicle, spec: redHatchback };
    const { x, z } = world.resolve(-1.5, 0, -1.4, 0);
    expect(distanceToCar({ x, z }, now.vehicle.car, redHatchback)).toBeGreaterThan(RADIUS);
    expect(x).toBe(-1.4);
  });

  it.each([
    ["traffic", { traffic: () => [{ ...box, speed: 0 }] }],
    ["a wreck", { wrecks: () => [{ ...box, speed: 0, low: true }] }],
    ["a parked car", { parked: () => [box] }],
    ["the police", { police: () => [{ ...box, speed: 0 }] }],
  ] as const)("is stopped by %s", (_name, things) => {
    expect(setup(FAR, things).walk()).toBeCloseTo(-1 - RADIUS, 9);
  });

  it("is not stopped by people, the own blanket or a car in the air", () => {
    const people = () => [{ x: 0, z: 0 }];
    const wrecks = () => [{ ...box, speed: 0, low: false }];
    expect(setup(FAR, { people, wrecks, picnic: () => picnic }).walk()).toBeGreaterThan(5);
  });

  it("ends at the edge of the area, has the height of the ground and reports contacts", () => {
    const { world, observe } = setup({ ...FAR, car: { ...FAR.car, x: 0 } });
    expect(world.resolve(99.9, 0, 100.1, 0)).toEqual({ x: 99.9, z: 0 });
    expect(world.heightAt(30, 0)).toBe(3);
    expect(observe).not.toHaveBeenCalled();
    world.resolve(-1.3, 0, -1.1, 0);
    expect(observe).toHaveBeenCalledWith("blocked", expect.closeTo(12, 9));
  });
});

/** A ring of walls around a rectangle; `hole` is a yard in the middle of another one. */
const house = (x0: number, z0: number, x1: number, z1: number, hole = false): Point[] => {
  const ring = [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
  return hole ? ring.reverse() : ring;
};
const STAND = { forward: 0, strafe: 0, run: false };

/** A world with houses and one wreck that a test can move. */
function yard(houses: readonly Point[][], things: Partial<BodySources> = {}) {
  const collider = createCollider(houses, []);
  const wreck = { x: 0, z: 0, heading: 0, halfLength: 2.05, halfWidth: 0.9, speed: 0, low: false };
  const vehicle = () => FAR;
  const clearance = vi.fn((x: number, z: number, range: number) => collider.clearance(x, z, range));
  const world = createWalkerWorld({
    collider: { ...collider, clearance },
    contains: (x, z) => Math.hypot(x, z) < 200,
    heightAt: () => 0,
    vehicle,
    bodiesNow: createBodies({ ...NOTHING, vehicle, wrecks: () => [wreck], ...things }),
  });
  return { world, wreck, clearance, inside: collider.insideFootprint };
}

/** How far a walker gets in 5 s in each of eight directions. */
const ways = (from: WalkerState, world: WalkerWorld) =>
  Array.from({ length: 8 }, (_, k) => {
    let walker = from;
    for (let step = 0; step < 300; step++)
      walker = stepWalker(walker, { ...STAND, forward: 1 }, (k * Math.PI) / 4, world);
    return Math.hypot(walker.x - from.x, walker.z - from.z);
  });

describe("a walker between a car and a wall (REQ-080)", () => {
  /** A car slides nose first along +x until its front is `gap` before x = 0. */
  function squeeze(houses: readonly Point[][], at: Point, gap: number, speed: number) {
    const { world, wreck, inside } = yard(houses);
    Object.assign(wreck, { heading: Math.PI / 2, low: true, x: -8 });
    let walker = spawnWalker(at.x, at.z, 0, world);
    let everInside = false;
    let farthest = 0;
    for (let step = 0; step < 300; step++) {
      wreck.x = Math.min(-gap - wreck.halfLength, wreck.x + speed / 60);
      walker = stepWalker(walker, STAND, 0, world);
      everInside ||= inside(walker.x, walker.z);
      farthest = Math.max(farthest, Math.hypot(walker.x - at.x, walker.z - at.z));
    }
    return { world, wreck, walker, everInside, farthest };
  }

  it.each([
    [0.05, 3],
    [0.29, 3],
    [0.4, 8],
    [0.05, 14],
    [0.2, 17],
  ])("%f m from the wall at %i m/s: never in the house, and free to go", (gap, speed) => {
    const { world, wreck, walker, everInside, farthest } = squeeze(
      [house(0, -10, 10, 10)],
      { x: -1.5, z: 0.2 },
      gap,
      speed,
    );
    expect(everInside).toBe(false);
    // Beside the car, not under it, and not thrown away by the way out.
    expect(circleOutOfBox(walker.x, walker.z, RADIUS - 1e-6, wreck)).toBeUndefined();
    expect(farthest).toBeLessThan(3);
    expect(Math.max(...ways(walker, world))).toBeGreaterThan(5);
    wreck.low = false;
    expect(Math.max(...ways(walker, world))).toBeGreaterThan(5);
  });

  it.each([0.05, 0.4, 0.75])("%f m from the corner of two walls", (gap) => {
    const { world, walker, everInside } = squeeze(
      [house(0, -10, 10, 10), house(-20, 1, 0, 10)],
      { x: -0.35, z: 0.65 },
      gap,
      14,
    );
    expect(everInside).toBe(false);
    expect(Math.max(...ways(walker, world))).toBeGreaterThan(5);
  });

  it("gets out of a corner that a car has closed, over the car", () => {
    const { world, wreck, inside } = yard([house(0, -10, 10, 10), house(-20, 0, 0, 10)]);
    const walker = spawnWalker(-0.4, -0.4, 0, world);
    expect(Math.max(...ways(walker, world))).toBeGreaterThan(5);
    // Across the corner: the player has room there, but no gap is wide enough to leave.
    Object.assign(wreck, { x: -1.3, z: -1.3, heading: -Math.PI / 4, low: true });
    expect(circleOutOfBox(walker.x, walker.z, RADIUS, wreck)).toBeUndefined();
    let out = walker;
    for (let step = 0; step < 300; step++)
      out = stepWalker(out, { ...STAND, forward: 1 }, (-3 * Math.PI) / 4, world);
    expect(Math.hypot(out.x, out.z)).toBeGreaterThan(5);
    expect(inside(out.x, out.z)).toBe(false);
  });

  it.each([
    ["wall", 0.62, -4, 0.2],
    ["car", 0.7, -1, -0.2],
  ])("goes along the %s through a gap of %f m without a hop", (_name, gap, start, yaw) => {
    const { world, wreck } = yard([house(0, -10, 10, 10)]);
    Object.assign(wreck, { x: -gap - wreck.halfWidth, z: 0, low: true });
    let walker = spawnWalker(-0.31, start, 0, world);
    for (let step = 0; step < 400; step++) {
      const { z } = walker;
      walker = stepWalker(walker, { ...STAND, forward: 1 }, yaw, world);
      expect(Math.abs(walker.z - z)).toBeLessThan(0.05);
    }
    expect(walker.z).toBeGreaterThan(2.5);
  });
});

describe("a walker beside the railing of a bridge (REQ-080, REQ-067)", () => {
  const rail = (x: number) => ({ x, z: 0, heading: 0, halfLength: 30, halfWidth: 0 });

  it.each([
    [0.5, -0.31, 8],
    [0.5, -0.9, 14],
    [0.02, -0.4, 3],
    [0.3, -0.6, 25],
  ])("stays on the deck when a wreck stops %f m before it", (gap, x, speed) => {
    const { world, wreck } = yard([], { parked: () => [rail(0)] });
    Object.assign(wreck, { heading: Math.PI / 2, low: true });
    let walker = spawnWalker(x, 0.2, 0, world);
    for (let step = 0; step < 200; step++) {
      wreck.x = Math.min(-gap, -6 + (step * speed) / 60) - wreck.halfLength;
      walker = stepWalker(walker, STAND, 0, world);
      expect(walker.x).toBeLessThan(0);
    }
    expect(circleOutOfBox(walker.x, walker.z, RADIUS - 1e-6, wreck)).toBeUndefined();
    expect(Math.max(...ways(walker, world))).toBeGreaterThan(5);
  });

  it("looks along the deck for a place when the car has none beside it, never over the railing", () => {
    // Two cars close the deck before and behind the wreck, from one railing to the other.
    const closed = { x: -1.5, heading: 0, halfLength: 2, halfWidth: 1.5 };
    const parked = () => [rail(0), rail(-3), { ...closed, z: 4.25 }, { ...closed, z: -4.25 }];
    const { world, wreck } = yard([], { parked });
    Object.assign(wreck, { x: -1.5, halfWidth: 1.4, low: true });
    const { x, z } = world.resolve(-0.31, 0, -0.31, 0);
    expect([x > -2.7, x < -0.3 + 1e-6]).toEqual([true, true]);
    // Past the end of the next car, not at the end of the railing 30 m away.
    expect(Math.abs(z)).toBeGreaterThan(6.5);
    expect(Math.abs(z)).toBeLessThan(9);
  });

  it("goes back rather than over it when no place is free", () => {
    const world = createWalkerWorld({
      collider: createCollider([], []),
      contains: (x) => Math.abs(x) < 0.2,
      heightAt: () => 0,
      vehicle: () => FAR,
      bodiesNow: createBodies({
        ...NOTHING,
        vehicle: () => FAR,
        // Longer than the search is wide.
        parked: () => [{ ...rail(0), halfLength: 90 }],
      }),
    });
    expect(world.resolve(-0.05, 0, 0.05, 0)).toEqual({ x: -0.05, z: 0 });
    expect(world.resolve(-0.05, 0, -0.02, 0)).toEqual({ x: -0.02, z: 0 });
  });
});

describe("the way to a free place (REQ-080)", () => {
  /** A wreck ends nose first 0.27 m before a long wall, with the player between them. */
  function pinned(...pillars: readonly Point[][]) {
    const { world, wreck } = yard([house(-20, 0, 20, 10), ...pillars]);
    Object.assign(wreck, { z: -0.27 - wreck.halfLength, low: true });
    return world.resolve(0.2, -0.3, 0.2, -0.3);
  }

  it("leads to the nearer side of the car", () => {
    expect(pinned().x).toBeCloseTo(1.2, 9);
  });

  it("leads through a house when there is no other: out of a closed yard", () => {
    const walls = [house(-3, -3, 0, 5), house(2, -3, 5, 5), house(0, 2, 2, 5), house(0, -3, 2, 0)];
    const { world, wreck, inside } = yard(walls);
    Object.assign(wreck, { x: 1, z: 0.9, halfLength: 0.8, low: true });
    const { x, z } = world.resolve(1, 1.65, 1, 1.65);
    expect(inside(x, z)).toBe(false);
    expect(x < -3 || x > 5 || z < -3 || z > 5).toBe(true);
    expect(Math.hypot(x - 1, z - 1.65)).toBeLessThan(6);
  });

  it("never through a part of a house while another place is free", () => {
    expect(pinned(house(0.55, -0.7, 0.85, 0)).x).toBeCloseTo(-1.2, 9);
  });
});

describe("a walker in a house or under their own car (REQ-080)", () => {
  it("stands outside after one step, and keeps still there", () => {
    const { world, inside } = yard([house(0, -10, 10, 10)]);
    const first = stepWalker(spawnWalker(0.3, 0, 0, world), STAND, 0, world);
    expect(inside(first.x, first.z)).toBe(false);
    expect(Math.hypot(first.x - 0.3, first.z)).toBeLessThanOrEqual(1 + 1e-9);
    // The way out is no speed: the figure does not fly on.
    let later = first;
    for (let step = 0; step < 60; step++) later = stepWalker(later, STAND, 0, world);
    expect([later.x, later.z, later.speed]).toEqual([first.x, first.z, 0]);
  });

  it("goes past a yard that has no way out", () => {
    const { world } = yard([house(-10, -10, 10, 10), house(-1, -1, 1, 1, true)]);
    const { x, z } = world.resolve(-1.3, 0, -1.3, 0);
    expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(10);
  });

  it("stays when no place is free, and the search ends", () => {
    const { world } = yard([house(-90, -90, 90, 90)]);
    expect(world.resolve(0, 0, 0, 0)).toEqual({ x: 0, z: 0 });
  });

  it("stands beside the own car that rolled over them", () => {
    const { world } = setup({ ...FAR, car: { ...FAR.car, x: 0 } });
    const { x, z } = world.resolve(0.5, 0, 0.5, 0);
    expect(distanceToCar({ x, z }, { x: 0, z: 0, heading: 0 })).toBeGreaterThan(RADIUS - 1e-6);
  });
});

describe("the cost of a step", () => {
  it("looks for no free place while nothing touches the walker", () => {
    const { world, wreck, clearance } = yard([house(0, -10, 10, 10)]);
    wreck.low = true;
    let walker = spawnWalker(-9, 0, 0, world);
    for (let step = 0; step < 60; step++)
      walker = stepWalker(walker, { ...STAND, forward: 1 }, 0, world);
    expect(clearance).not.toHaveBeenCalled();
    // At the car it looks, but only a little.
    world.resolve(-1.25, 0, -1.15, 0);
    expect(clearance.mock.calls.length).toBeGreaterThan(0);
    expect(clearance.mock.calls.length).toBeLessThan(50);
  });
});

describe("the cost of a step in a narrow yard", () => {
  it("looks for the way out once while nobody moves, and again when something has moved", () => {
    const walls = [house(-9, -9, 0, 9), house(2.8, -9, 9, 9), house(0, 2.8, 2.8, 9)];
    const { world, wreck, clearance } = yard(walls);
    // Across the open end.
    Object.assign(wreck, { x: 1.4, z: -0.9, heading: Math.PI / 2, low: true });
    const press = { ...STAND, forward: 1 };
    let walker = spawnWalker(0.35, 0.35, 0, world);
    const cost = () => {
      clearance.mockClear();
      walker = stepWalker(walker, press, Math.PI, world);
      return clearance.mock.calls.length;
    };
    for (let step = 0; step < 10; step++) cost();
    const at = { x: walker.x, z: walker.z };
    const costs = Array.from({ length: 60 }, cost);
    expect({ x: walker.x, z: walker.z }).toEqual(at);
    expect(Math.max(...costs)).toBe(0);
    // The rounding of a push is no move.
    world.resolve(at.x, at.z, at.x, at.z);
    clearance.mockClear();
    world.resolve(at.x, at.z, at.x + 1e-9, at.z);
    world.resolve(at.x, at.z, at.x - 1e-9, at.z);
    expect(clearance.mock.calls.length).toBe(0);
    // The car gives a little way: the answer may be another one.
    wreck.z -= 0.001;
    expect(cost() + cost()).toBeGreaterThan(100);
  });
});

describe("a walker who is put somewhere", () => {
  const { world } = setup();
  const before = spawnWalker(50, 50, 0, world);

  it("stands on the ground there, and is drawn there at once", () => {
    const frame = blendWalker(before, before, 0);
    const walker = standWalker({ x: 10, z: 20 }, 1.5, world, frame);
    expect(walker).toEqual(spawnWalker(10, 20, 1.5, world));
    expect(frame).toMatchObject({ x: 10, y: 1, z: 20, heading: 1.5 });
  });

  it("hangs at a height under the parachute, over its ground", () => {
    const frame = blendWalker(before, before, 0);
    expect(standWalker({ x: 10, z: 20 }, 0, world, frame, 30)).toMatchObject({ y: 30, speed: 0 });
    expect(frame).toMatchObject({ x: 10, y: 30 });
    expect(frame.figureY).toBeCloseTo(1, 1);
  });
});
