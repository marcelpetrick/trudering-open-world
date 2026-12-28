// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-018, CR-09: a fence stops the player on foot; an open gate and a torn opening let them through.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { redHatchback } from "../../../src/car/spec";
import { createBodies, type BodySources, type OwnVehicle } from "../../../src/game/bodies";
import { createCollider, type Point } from "../../../src/game/collision";
import { RADIUS, spawnWalker, stepWalker } from "../../../src/game/walker";
import { createFooting, createWalkerWorld } from "../../../src/game/walkerPlace";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife, type BarrierRecord } from "../../../src/street/furniture";
import { NOTHING } from "./nothing";

const FAR: OwnVehicle = { car: { x: 90, z: 0, heading: 0, speed: 0 }, spec: redHatchback };
const line = (p: BarrierRecord["p"], more: Partial<BarrierRecord> = {}): BarrierRecord => ({
  ...{ p, h: 1, look: "mesh" },
  ...more,
});
/** Along x at z = 0. */
const straight = (more: Partial<BarrierRecord> = {}) =>
  line(
    [
      [-20, 0],
      [20, 0],
    ],
    more,
  );

function yard(
  fences: readonly BarrierRecord[],
  things: Partial<BodySources> = {},
  houses: readonly Point[][] = [],
) {
  const street = { ...emptyStreetLife(), fences: [...fences] };
  const field = createBreakables({
    grid: createCarCollisionGrid([]),
    ...{ street, trees: [], groundAt: () => 0 },
  });
  const vehicle = () => FAR;
  const world = createWalkerWorld({
    collider: createCollider(houses, []),
    contains: (x, z) => Math.hypot(x, z) < 200,
    heightAt: () => 0,
    fencesNear: field.fencesNear,
    bodiesNow: createBodies({ ...NOTHING, vehicle, parked: field.standingCars, ...things }),
    vehicle,
  });
  /** Runs from a place in a direction for so many seconds: each step. */
  function run(x: number, z: number, yaw: number, seconds = 4) {
    let walker = spawnWalker(x, z, yaw, world);
    return Array.from({ length: seconds * 60 }, () => {
      walker = stepWalker(walker, { forward: 1, strafe: 0, run: true }, yaw, world);
      return walker;
    });
  }
  return { field, world, run };
}
const last = <T>(list: readonly T[]) => list.at(-1) as T;

describe("a fence and the player on foot (REQ-018, CR-09)", () => {
  it.each([
    ["from the south", -3, 0, -RADIUS],
    ["from the north", 3, Math.PI, RADIUS],
  ])("stops them %s, and they stand still there", (_, from, yaw, stop) => {
    const steps = yard([straight()]).run(1, from, yaw);
    expect(last(steps).z).toBeCloseTo(stop, 9);
    expect(last(steps).x).toBeCloseTo(1, 9);
    expect(last(steps).speed).toBeCloseTo(0, 6);
  });

  it("lets them slide along it at the speed of their way beside it, without a jolt", () => {
    const steps = yard([straight()]).run(-15, -2, Math.PI / 4, 5);
    const beside = steps.slice(120);
    expect(Math.min(...beside.map(({ z }) => z))).toBeCloseTo(-RADIUS, 9);
    expect(Math.max(...beside.map(({ z }) => z))).toBeCloseTo(-RADIUS, 9);
    for (const { speed } of beside) expect(speed).toBeCloseTo(4 * Math.SQRT1_2, 2);
  });

  it("is too low to stop somebody below 0.2 m, as for a car", () => {
    expect(last(yard([straight({ h: 0.19 })]).run(1, -3, 0)).z).toBeGreaterThan(3);
    expect(last(yard([straight({ h: 0.2 })]).run(1, -3, 0)).z).toBeCloseTo(-RADIUS, 9);
  });

  it.each([
    ["straight on", [0, 0], [20, 0]],
    ["away from them", [0, 0], [20, 6]],
    ["towards them", [0, 0], [20, -6]],
  ] as const)("does not catch them where two pieces meet that lead %s", (_, joint, end) => {
    const { run } = yard([line([[-20, 0], joint, end])]);
    const steps = run(-6, -0.6, Math.PI / 3, 5).slice(30);
    expect(last(steps).x).toBeGreaterThan(5);
    for (const { speed } of steps) expect(speed).toBeGreaterThan(2);
  });

  it.each([
    ["square", [0, -20]],
    ["narrow", [-20, -8]],
    ["wide", [2, -20]],
  ] as const)("holds them in a %s corner without a jitter", (_, end) => {
    const { run } = yard([line([[-20, 0], [0, 0], end])]);
    const steps = run(-9, -1.5, Math.PI / 2 - 0.2, 6);
    const rest = steps.slice(-60);
    expect(last(steps).z).toBeLessThan(0);
    expect(new Set(rest.map(({ x, z }) => `${x.toFixed(6)},${z.toFixed(6)}`)).size).toBe(1);
  });
});

describe("the ways through a fence", () => {
  const gate = straight({ gates: [[20, 3, 1]] });

  it("lets them through an open gate, also when they touch a post", () => {
    const { run } = yard([gate]);
    expect(last(run(0, 3, Math.PI)).z).toBeLessThan(-3);
    expect(last(run(0, -3, 0)).z).toBeGreaterThan(3);
    // 0.05 m into the post: it leads them into the gate.
    for (const x of [-1.25, 1.25]) expect(last(run(x, 3, Math.PI)).z, `${x}`).toBeLessThan(-3);
    expect(last(run(4, 3, Math.PI)).z).toBeCloseTo(RADIUS, 9);
  });

  it("stops them at an open leaf", () => {
    // The leaves stand at x = -1.5 and 1.5, from the line to z = -1.5.
    const { run } = yard([gate]);
    expect(last(run(0, -0.8, Math.PI / 2)).x).toBeCloseTo(1.5 - RADIUS, 9);
    expect(last(run(4, -0.8, -Math.PI / 2)).x).toBeCloseTo(1.5 + RADIUS, 9);
  });

  it("lets them through the opening that a car has torn, and nowhere else", () => {
    const { field, run } = yard([straight()]);
    const [item] = [...field.grid.cells.values()].flat();
    if (!item) throw new Error("no fence");
    const contact = { kind: "fence", point: [0, 0], normal: [0, -1], impactSpeed: 20 } as const;
    const car = { x: 0, z: -2, heading: 0, speed: 20, mass: 1250, width: 1.8 };
    expect(last(run(0, -3, 0)).z).toBeCloseTo(-RADIUS, 9);
    expect(field.strike(item, contact, car)?.barrier).toBeDefined();
    expect(last(run(0, -3, 0)).z).toBeGreaterThan(3);
    expect(last(run(4, -3, 0)).z).toBeCloseTo(-RADIUS, 9);
  });
});

describe("a push beside a fence", () => {
  const wreck = (x: number, z: number) => ({
    ...{ x, z, heading: 0, halfLength: 2, halfWidth: 0.9, speed: 0, low: true },
  });

  it.each([3, 9, 20])("never puts them on its other side, at %i m/s", (speed) => {
    const one = wreck(0, -8);
    const { world } = yard([straight()], { wrecks: () => [one] });
    let walker = spawnWalker(0.2, -1.5, 0, world);
    for (let step = 0; step < 240; step++) {
      one.z = Math.min(-2.05, one.z + speed / 60);
      walker = stepWalker(walker, { forward: 0, strafe: 0, run: false }, 0, world);
      expect(walker.z).toBeLessThan(0);
    }
    // Out of the gap between the car and the fence, and free to go.
    expect(Math.abs(walker.x)).toBeGreaterThan(0.9 + RADIUS - 1e-6);
  });

  it("looks for a place on this side, also when fences 12 m away close the yard", () => {
    const square = line([
      [-14, -14],
      [14, -14],
      [14, 14],
      [-14, 14],
      [-14, -14],
    ]);
    // Everything in the yard but one corner is full.
    const full = [
      { ...wreck(0, -3), halfLength: 10.9, halfWidth: 13.9 },
      { ...wreck(-3, 11), halfLength: 2.9, halfWidth: 10.9 },
    ];
    const { world } = yard([square], { wrecks: () => full });
    // The nearest free place of all is 11 m away behind a fence, the corner 16 m.
    const { x, z } = world.resolve(-3.5, -3, -3.5, -3);
    expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(14);
    expect(x).toBeGreaterThan(8);
    expect(z).toBeGreaterThan(8);
  });

  it.each([
    // Its side is 0.1 m before the fence, and 0.2 m behind it: past that they would stand free.
    ["on their side", -1],
    ["on both sides", -0.7],
  ])("holds also when the own car is there at once %s", (_, side) => {
    const { field } = yard([straight()]);
    const own = { ...FAR.car };
    const vehicle = () => ({ car: { ...own }, spec: redHatchback });
    const world = createWalkerWorld({
      ...{ collider: createCollider([], []), contains: () => true, heightAt: () => 0, vehicle },
      ...{ fencesNear: field.fencesNear, bodiesNow: createBodies({ ...NOTHING, vehicle }) },
    });
    const walker = { x: 0, z: -0.31 };
    expect(world.resolve(walker.x, walker.z, walker.x, walker.z)).toEqual(walker);
    Object.assign(own, { x: 0, z: side, heading: Math.PI / 2 });
    const { x, z } = world.resolve(walker.x, walker.z, walker.x, walker.z);
    expect(z).toBeLessThan(0);
    expect(Math.hypot(x, z)).toBeGreaterThan(0.5);
  });
});

it("without a fence near, the own car pushes them to its side in one step", () => {
  const { field } = yard([straight()]);
  const own = { ...FAR.car };
  const vehicle = () => ({ car: { ...own }, spec: redHatchback });
  const world = createWalkerWorld({
    ...{ collider: createCollider([], []), contains: () => true, heightAt: () => 0, vehicle },
    ...{ fencesNear: field.fencesNear, bodiesNow: createBodies({ ...NOTHING, vehicle }) },
  });
  world.resolve(0, 30, 0, 30);
  Object.assign(own, { x: 0, z: 29.5, heading: Math.PI / 2 });
  const { x, z } = world.resolve(0, 30, 0, 30);
  expect(x).toBeCloseTo(0, 9);
  expect(z).toBeCloseTo(29.5 + redHatchback.width / 2 + RADIUS, 6);
});

describe("where somebody can be put, and from where", () => {
  const { field } = yard([straight()]);
  /** The railing of a bridge along x at z = 10. */
  const railing = { x: 0, z: 10, heading: Math.PI / 2, halfLength: 20, halfWidth: 0 };
  const { isClear, hasRoom, canStand, canReach } = createFooting({
    collider: createCollider(
      [
        [
          { x: 4, z: 4 },
          { x: 8, z: 4 },
          { x: 8, z: 8 },
          { x: 4, z: 8 },
        ],
      ],
      [],
    ),
    contains: (x) => x < 100,
    fencesNear: field.fencesNear,
    railings: () => [railing],
  });

  it("is not within their own radius of a fence or a railing", () => {
    for (const z of [0, 10]) {
      expect(isClear(1, z + RADIUS - 0.01)).toBe(false);
      expect(isClear(1, z + RADIUS + 0.01)).toBe(true);
      expect(isClear(1, z + RADIUS + 0.01, RADIUS + 0.02)).toBe(false);
    }
  });

  it("is in the area, beside houses, and farther from a fence than from a wall when asked", () => {
    expect([hasRoom(1, 5, 0.3), hasRoom(101, 5, 0.3), hasRoom(6, 6, 0.3)]).toEqual([
      ...[true, false, false],
    ]);
    expect([hasRoom(3.65, 6, 0.3, 0.4), hasRoom(3.75, 6, 0.3)]).toEqual([true, false]);
    expect([hasRoom(1, 0.35, 0.3), hasRoom(1, 0.35, 0.3, 0.4)]).toEqual([true, false]);
    expect([canStand(1, 0.29), canStand(1, 0.31), canStand(6, 6)]).toEqual([false, true, false]);
  });

  it("is never across a fence or a railing, but beside its end", () => {
    const reach = canReach({ x: 1, z: 2 });
    expect([reach(1, 5), reach(1, -2), reach(1, 12), reach(1, 0.1)]).toEqual([
      ...[true, false, false, false],
    ]);
    expect(canReach({ x: 21, z: 2 })(21, -2)).toBe(true);
    // Somebody who touches the fence already keeps their side.
    expect([canReach({ x: 1, z: 0.1 })(1, 2), canReach({ x: 1, z: 0.1 })(1, -2)]).toEqual([
      ...[true, false],
    ]);
  });
});
