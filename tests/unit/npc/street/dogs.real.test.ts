// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-087 on the shipped map: each dog goes the way of its walker for two minutes, with fences, hedges,
// houses, crossings, parked cars and a car that drives at a walker each 5 s.
import { beforeAll, describe, expect, it } from "vitest";
import { circleOutOfBox } from "../../../../src/cars/collision";
import { DOG_RADIUS } from "../../../../src/npc/dogWalkers";
import { pedestrianPose, pedestrianState } from "../../../../src/npc/pedestrians";
import { createNpcSimulation } from "../../../../src/npc/simulation";
import { LEASH, collarOf, createDogs, leashLength, type XZ } from "../../../../src/npc/street/dogs";
import { createFenceBetween } from "../../../../src/street/fenceBetween";
import { loadRealWorld } from "../../police/realWorld";
import { alone } from "../alone";

const DT = 1 / 30;
const SECONDS = 120;
let world: ReturnType<typeof loadRealWorld>;
beforeAll(() => {
  world = loadRealWorld();
}, 60_000);

/** Two minutes around a place; everything that goes wrong with a dog is counted. */
function watch(seed: number) {
  const [x = NaN, , z = NaN] = world.carSpawn;
  const { graph, street, breakables, collider } = world;
  const inside = collider.insideFootprint;
  const fenceBetween = createFenceBetween(street, () => breakables.breaks);
  const npc = createNpcSimulation(graph, {
    ...{ seed, fenceBetween, insideFootprint: inside },
    carRing: { min: 20, max: 180, despawn: 200, target: 20 },
    pedestrianRing: { min: 0, max: 180, despawn: 200, target: 200 },
  });
  const dogs = createDogs(graph.walk);
  const parked = breakables.standingCars().filter((box) => Math.hypot(box.x - x, box.z - z) < 260);
  const size = { halfLength: 2, halfWidth: 0.9 };
  const count = { steps: 0, loose: 0, fence: 0, house: 0, car: 0, across: 0, leash: 0 };
  const states = new Set<string>();
  const walks = new Set<string>();
  const before = new Map<number, XZ>();
  let car: { x: number; z: number; heading: number; speed: number } | undefined;
  npc.step(0, alone({ x, z }));
  for (let i = 0; i < SECONDS / DT; i++) {
    const owners = npc.pedestrians.filter(({ dog }) => dog > 0);
    if (i % 150 === 0) {
      // From behind or from ahead, a little beside the walker, at 30 to 90 km/h.
      const one = owners[(i / 150) % owners.length];
      if (one) {
        const at = pedestrianPose(graph.walk, one);
        const turn = one.heading + (i % 300 === 0 ? 0 : Math.PI);
        const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
        const off = ((i / 150) % 5) * 0.6 - 1.2;
        const start = { x: at.x - 30 * sin + off * cos, z: at.z - 30 * cos - off * sin };
        car = { ...start, heading: turn, speed: 8 + ((i / 150) % 3) * 8 };
      }
    }
    if (car) {
      const { heading, speed } = car;
      car.x += Math.sin(heading) * speed * DT;
      car.z += Math.cos(heading) * speed * DT;
    }
    npc.step(DT, alone({ x, z, car }));
    const boxes = [...npc.carBoxes(), ...parked, ...(car ? [{ ...car, ...size }] : [])];
    dogs.step(DT, npc.pedestrians, {
      ...{ insideFootprint: inside, fenceBetween, boxes, eyes: [{ x, z }], canSee: () => true },
    });
    for (const one of npc.pedestrians) if (one.dog > 0) walks.add(pedestrianState(graph.walk, one));
    for (const dog of dogs.all) {
      const last = before.get(dog.id) ?? dog;
      before.set(dog.id, { x: dog.x, z: dog.z });
      count.steps++;
      states.add(dog.state);
      if (fenceBetween(last.x, last.z, dog.x, dog.z, "standing")) count.fence++;
      if (inside(dog.x, dog.z) && !inside(last.x, last.z)) count.house++;
      if (boxes.some((box) => circleOutOfBox(dog.x, dog.z, DOG_RADIUS, box))) count.car++;
      if (dog.state === "loose") count.loose++;
      else {
        const { holder } = dog;
        count.leash = Math.max(count.leash, leashLength(holder, collarOf(dog)));
        if (fenceBetween(holder.x, holder.z, dog.x, dog.z, "standing")) count.across++;
      }
    }
  }
  return { count, states, walks, breeds: new Set(dogs.all.map(({ breed }) => breed)) };
}

describe("dogs on the shipped map (REQ-087)", () => {
  it.each([
    // Here the car pushes one walker 50 m along between two houses (REQ-031), faster than a dog runs.
    [2, 0.004],
    [3, 0.001],
  ])(
    "go no way through a fence, a house or a car, and stay on the leash (seed %i)",
    (seed, most) => {
      const { count, states, walks, breeds } = watch(seed);
      const { steps, loose, leash, ...wrong } = count;
      expect(steps).toBeGreaterThan(50_000);
      expect(wrong).toEqual({ fence: 0, house: 0, car: 0, across: 0 });
      // A jump can take a walker too far for a moment.
      expect(loose / steps).toBeLessThan(most);
      expect(leash).toBeLessThanOrEqual(LEASH);
      expect(leash).toBeGreaterThan(1);
      for (const state of ["follow", "sniff", "sit", "fright"]) expect(states).toContain(state);
      for (const state of ["walk", "jog", "pause", "flee", "cross"]) expect(walks).toContain(state);
      expect(breeds).toEqual(new Set([1, 2, 3]));
    },
    120_000,
  );
});
