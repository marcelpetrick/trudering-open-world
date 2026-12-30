// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059 on the shipped map: parked cars that the red car shoved onto a lane. No traffic car waits
// for a minute because of one while the player looks at it, and none drives through it.
import { beforeAll, describe, expect, it } from "vitest";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { redHatchback } from "../../../src/car/spec";
import { gridWall } from "../../../src/car/wreckWall";
import { boxContact } from "../../../src/cars/collision";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { createBreakables, type Breakables } from "../../../src/street/breakables";
import { loadRealWorld } from "../police/realWorld";
import { alone } from "./alone";

type World = ReturnType<typeof loadRealWorld>;
let world: World;
beforeAll(() => {
  world = loadRealWorld();
}, 60_000);

function parked(field: Breakables, index: number) {
  const box = field.parkedCars()[index];
  if (!box) throw new Error("The map must have the parked car");
  return box;
}

/** The red car hits the parked car straight from behind; returns where that car stops. */
function shove(index: number, kmh: number) {
  // A field of its own, so that each case starts with the parked cars in their places.
  const { grid, street, trees } = world;
  const field = createBreakables({ grid, street, trees, groundAt: () => 0 });
  const { x, z, heading } = parked(field, index);
  const spawn = { x: x - Math.sin(heading) * 7, z: z - Math.cos(heading) * 7, heading };
  let session = newCarSession(spawn);
  session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
  for (let tick = 0; tick < 360; tick++) {
    const input = { throttle: 0, steer: 0, brake: tick >= 20, handbrake: false };
    session = stepCarSession(session, input, field.grid, {
      spawn,
      damage: false,
      breaks: (obstacle, contact, car, energy, spec) =>
        field.strike(obstacle, contact, { ...car, mass: spec.mass, width: spec.width }, energy),
    }).session;
    field.step(1 / 60, {
      ...session.car,
      length: redHatchback.length,
      width: redHatchback.width,
    });
  }
  return { field, box: parked(field, index) };
}

/** The longest time (s) that a traffic car stands near the shoved car, and the deepest touch. */
function watch(index: number, kmh: number, seconds: number, seed = 3) {
  const { field, box } = shove(index, kmh);
  const lying = field.lying();
  const npc = createNpcSimulation(world.graph, {
    seed,
    wall: gridWall(() => field.grid),
    carRing: { min: 30, max: 140, despawn: 200, target: 14 },
    pedestrianRing: { min: 20, max: 30, despawn: 60, target: 0 },
  });
  const stands = new Map<number, number>();
  let [longest, deepest] = [0, 0];
  for (let tick = 0; tick < seconds * 30; tick++) {
    npc.step(1 / 30, alone({ x: box.x, z: box.z, lying }));
    const speeds = npc.cars.map(({ id, speed }) => ({ id, speed }));
    npc.carBoxes().forEach((place, at) => {
      const { id = 0, speed = 0 } = speeds[at] ?? {};
      const near = Math.hypot(place.x - box.x, place.z - box.z) < 14;
      const time = near && speed < 0.3 ? (stands.get(id) ?? 0) + 1 / 30 : 0;
      stands.set(id, time);
      longest = Math.max(longest, time);
      for (const thing of lying) deepest = Math.max(deepest, boxContact(place, thing)?.depth ?? 0);
    });
  }
  return { lying: lying.length, longest, deepest };
}

describe("REQ-059 shoved cars on the lanes of the shipped map", () => {
  // Before cars went round a thing at a junction, each of these held a car for a minute or more. The
  // result depends on the traffic, so other seeds hold a car in other cases (A-57).
  it.each([
    [2, 30],
    [11, 30],
    [13, 60],
    [14, 60],
    [20, 60],
    [21, 30],
    [32, 30],
    [32, 60],
    [37, 30],
    [43, 60],
  ])(
    "no car waits for a minute behind parked car %i, shoved at %i km/h",
    (index, kmh) => {
      const { lying, longest, deepest } = watch(index, kmh, 120);
      expect(lying).toBe(1);
      expect(longest).toBeLessThan(60);
      expect(deepest).toBeLessThan(0.05);
    },
    60_000,
  );

  // Traffic does not test the outline of the car on a turn link, so there it can cut a corner of the
  // shoved car. A-57 states how deep; a car that drove through the middle would be 1.7 m deep.
  it.each([
    [21, 60, 3],
    [21, 60, 5],
    [11, 60, 5],
    [33, 30, 5],
  ])(
    "traffic cuts at most 0.6 m into parked car %i, shoved at %i km/h, with random seed %i",
    (index, kmh, seed) => {
      expect(watch(index, kmh, 240, seed).deepest).toBeLessThan(0.6);
    },
    60_000,
  );
});
