// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: the tank rolls over posts and parked cars; a house stops it (A-58). What breaks for
// every vehicle is in vehicleBreaks.test.ts.
import { describe, expect, test } from "vitest";
import {
  collideCar,
  createCarCollisionGrid,
  rolledOver,
  type CarCollisionGrid,
} from "../../../src/car/collision";
import { CRUSH_MASS, PUSH_SECONDS, crushPush, keepRolling, withPush } from "../../../src/car/crush";
import { FULL_HEALTH, stepDamage } from "../../../src/car/damage";
import type { CarInput, CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession, type CarEvent } from "../../../src/car/session";
import { buggy, redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";
import { hitPost, UPRIGHT } from "../../../src/street/posts";

const gas: CarInput = { throttle: 1, steer: 0, brake: false, handbrake: false };
const spawn = { x: 0, z: 0, heading: 0 };
const wall = (z: number, half = 0.1): [number, number][] => [
  [-9, z - half],
  [9, z - half],
  [9, z + half],
  [-9, z + half],
];
const post = { x: 0.4, z: 12, radius: 0.07 };
/** The same car stands in the grid and in the street data, as in the game. */
const PARKED: [number, number, number] = [0, 12, 0];
const grids: Record<string, CarCollisionGrid> = {
  post: createCarCollisionGrid([], [post], 12, "post"),
  parked: withParkedCars(createCarCollisionGrid([]), [PARKED]),
  building: createCarCollisionGrid([wall(12, 2)]),
};

/** Drives straight at the obstacle at 12 m; a crushed thing leaves the grid, as in the game. */
function run(grid: CarCollisionGrid, spec: VehicleSpec, kmh = 50, damage = true) {
  const parkedCars = grid === grids.parked ? [PARKED] : [];
  let session = newCarSession(spawn);
  session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
  const events: CarEvent[] = [];
  const field = createBreakables({
    grid,
    street: { ...emptyStreetLife(), parkedCars },
    trees: [],
    groundAt: () => 0,
  });
  for (let tick = 0; tick < 240; tick++) {
    const step = stepCarSession(session, gas, field.grid, { spawn, spec, damage });
    session = step.session;
    for (const event of step.events) {
      events.push(event);
      if (event.type === "crush") field.drop(event.obstacle);
    }
  }
  return { session, events, grid: field.grid };
}

describe("rolling over things", () => {
  test.each(["post", "parked"] as const)(
    "the tank rolls over a %s with little loss of speed and no damage",
    (kind) => {
      const grid = grids[kind] as CarCollisionGrid;
      const free = run(createCarCollisionGrid([]), tank).session.car;
      const { session, events, grid: after } = run(grid, tank);
      expect(session.car.z).toBeGreaterThan(30);
      expect(session.car.z).toBeGreaterThan(0.93 * free.z);
      expect(session.damage).toEqual(FULL_HEALTH);
      // It breaks once, and nothing is left in the way of the others.
      expect(events).toEqual([expect.objectContaining({ type: "crush", kind })]);
      expect(events[0]).toMatchObject({
        x: kind === "parked" ? 0 : 0.4,
        z: 12,
      });
      expect((events[0] as { speed: number }).speed).toBeGreaterThan(11);
      expect(run(after, redHatchback).session.car.z).toBeGreaterThan(30);
    },
  );

  test("a house stops the tank", () => {
    const { session, events } = run(grids.building as CarCollisionGrid, tank);
    expect(session.car.z).toBeLessThan(10 - tank.length / 2 + 0.01);
    expect(events[0]).toMatchObject({ type: "crash", crash: { kind: "building" } });
  });

  test.each([
    ["the red car", redHatchback],
    ["the buggy", buggy],
  ])("%s rolls over nothing", (_, spec) => {
    const { session, events } = run(grids.parked as CarCollisionGrid, spec);
    expect(session.car.z).toBeLessThan(12);
    expect(events.some(({ type }) => type === "crush")).toBe(false);
  });

  test("a parked car still counts as a wall for the red car", () => {
    const from = at(60);
    const hit = collideCar(grids.parked as CarCollisionGrid, from, { ...from, z: 12 });
    expect(hit.contact?.kind).toBe("building");
  });

  test("only things under the box are rolled over", () => {
    const grid = grids.post as CarCollisionGrid;
    const front = post.z - tank.length / 2 - post.radius;
    expect(rolledOver(grid, { ...at(0), z: front - 0.01 }, tank)).toEqual([]);
    expect(rolledOver(grid, { ...at(0), z: front + 0.01 }, tank)).toHaveLength(1);
  });

  test("the loss of speed follows the masses", () => {
    expect(keepRolling("parked", tank)).toBeCloseTo(60000 / (60000 + CRUSH_MASS.parked), 12);
    expect(keepRolling("post", tank)).toBeCloseTo(60000 / 60080, 12);
    expect(keepRolling("parked", redHatchback)).toBeLessThan(0.55);
  });
});

const at = (kmh: number): CarState => ({ x: 0, z: 0, heading: 0, speed: kmh / 3.6, steerAngle: 0 });

describe("armour", () => {
  const contact = {
    kind: "building" as const,
    point: [0, 3.8] as const,
    normal: [0, -1] as const,
    impactSpeed: 60 / 3.6,
  };

  test("the tank takes a small share of the damage, but a crash is never free", () => {
    const full = stepDamage(FULL_HEALTH, contact, 0, "building", spawn);
    const light = stepDamage(FULL_HEALTH, contact, 0, "building", spawn, tank.damageShare);
    expect(full.crash?.cost).toBe(19);
    expect(light.crash?.cost).toBe(3);
    expect(light.state.health).toBe(97);
    expect(full.state.wear?.panels.frontBumper?.hinge).toBeGreaterThan(0.5);
    expect(light.state.wear?.panels.frontBumper?.hinge).toBe(0);
    const soft = { ...contact, impactSpeed: 9 / 3.6 };
    expect(stepDamage(FULL_HEALTH, soft, 0, "building", spawn, 0.15).crash?.cost).toBe(1);
    // The session and the traffic use the share of the vehicle.
    const { events } = run(grids.building as CarCollisionGrid, tank);
    expect(events[0]).toMatchObject({ crash: { cost: 3 } });
  });
});

describe("slopes and kerbs in the session", () => {
  const probe = (rise: number, kerb = 0) => ({
    surfaceAt: (_: number, z: number) =>
      kerb > 0 && z > 6 ? ("sidewalk" as const) : ("carriageway" as const),
    groundAt: (_: number, z: number) => rise * z + (z > 6 ? kerb : 0),
  });
  const cross = (spec: VehicleSpec, road: ReturnType<typeof probe>, kmh: number) => {
    let session = newCarSession(spawn);
    session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
    for (let tick = 0; tick < 60; tick++)
      session = stepCarSession(session, gas, createCarCollisionGrid([]), {
        spawn,
        spec,
        road,
        surfaceAt: road.surfaceAt,
      }).session;
    return session;
  };

  test("the ground under the axles slows the car on a steep bank", () => {
    const flat = cross(redHatchback, probe(0), 30).car.speed;
    expect(cross(redHatchback, probe(0.3), 30).car.speed).toBeLessThan(flat - 1.5);
    expect(cross(redHatchback, probe(0.03), 30).car.speed).toBe(flat);
  });

  test("a kerb bends a wheel of the red car, not of the buggy or the tank, and slows no one", () => {
    const wheels = (spec: VehicleSpec) =>
      Object.keys(cross(spec, probe(0, 0.12), 55).damage.wear?.wheels ?? {});
    expect(wheels(redHatchback)).not.toEqual([]);
    expect(wheels(buggy)).toEqual([]);
    expect(wheels(tank)).toEqual([]);
    for (const spec of [redHatchback, buggy, tank]) {
      const lost = cross(spec, probe(0), 55).car.speed - cross(spec, probe(0, 0.12), 55).car.speed;
      expect(lost * 3.6).toBeLessThan(6);
    }
  });
});

test("a post falls under the tank at walking speed; the push never gets weaker than the speed", () => {
  const fallen = (push: number) => hitPost(UPRIGHT, push * 3.6, [0, 1], [0, 1]).stage;
  expect(fallen(crushPush("post", 1))).toBe("broken");
  expect(crushPush("parked", 1)).toBe(12);
  expect(crushPush("parked", 16)).toBe(16);
  expect(crushPush("post", 25)).toBe(25);
});

describe("pushing a thing over", () => {
  const [tree, other] = [{}, {}];
  const contact = { kind: "tree", point: [0, 4], normal: [0, -1], impactSpeed: 0.1 } as const;
  const car: CarState = { ...spawn, speed: 0.1, steerAngle: 0 };
  /** The speed that an obstacle feels after the tank has pushed the tree for so long. */
  const felt = (obstacle: object, seconds: number, impactSpeed = 0.1, earlier = 1) => {
    let speed = NaN;
    const breaks = withPush(
      (_obstacle, hit) => {
        speed = hit.impactSpeed;
        return undefined;
      },
      { obstacle: tree, seconds },
      tank,
    );
    breaks?.(obstacle, { ...contact, impactSpeed }, car, earlier, tank);
    return speed;
  };

  test("only the pushed thing feels the speed that fells a big tree, and only after 1.5 s", () => {
    const limit = (50 * Math.sqrt(1250 / 60000)) / 3.6;
    expect(PUSH_SECONDS).toBe(1.5);
    expect(felt(tree, 1.5)).toBeCloseTo(limit, 9);
    expect(felt(tree, 1.5, 0.1, 0.5)).toBeCloseTo(limit / 2, 9);
    expect(felt(tree, 1.49)).toBe(0.1);
    expect(felt(other, 1.5)).toBe(0.1);
    // A real hit stays as hard as it is.
    expect(felt(tree, 1.5, 9)).toBe(9);
  });
});
