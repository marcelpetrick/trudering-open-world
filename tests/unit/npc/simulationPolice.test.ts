// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051: traffic and people make way for the police car of a chase.
import { describe, expect, it } from "vitest";
import { circleOutOfBox } from "../../../src/cars/collision";
import { PERSON_RADIUS, pedestrianPose } from "../../../src/npc/pedestrians";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { halfLength } from "../../../src/npc/traffic";
import { alone, type ViewOfOne } from "./alone";
import { straight, town } from "./fixtures";

const DT = 1 / 30;
const nobody = { min: 20, max: 100, despawn: 200, target: 0 };
const box = { halfLength: 2.05, halfWidth: 0.9 };

/** One traffic car on a straight lane towards -z, 60 m before the police car. */
function following(police: { readonly z: number }) {
  const npc = createNpcSimulation(straight(), {
    carRing: { min: 40, max: 150, despawn: 400, target: 1 },
    pedestrianRing: nobody,
  });
  npc.step(DT, alone({ x: 0, z: -130 }));
  const [car] = npc.cars;
  if (!car) throw new Error("no car");
  Object.assign(car, { s: -police.z - 60, speed: 50 / 3.6 });
  return { npc, car };
}

describe("the police car among the traffic (REQ-051)", () => {
  it("stops a traffic car behind a standing police car, without a honk or a pass", () => {
    const police = { x: 0, z: -200, heading: Math.PI, speed: 0, ...box };
    const { npc, car } = following(police);
    npc.step(20, alone({ x: 0, z: -130, police: [police] }));
    expect(car.speed).toBeLessThan(0.1);
    const gap = 200 - box.halfLength - (car.s + halfLength(car));
    // Another police car beside the lane does not change that (REQ-061).
    npc.step(1, alone({ x: 0, z: -130, police: [{ ...police, x: 5 }, police] }));
    expect(car.speed).toBeLessThan(0.1);
    expect(gap).toBeGreaterThan(1);
    expect(gap).toBeLessThan(4);
    expect(npc.events).toEqual([]);
    // Once the police car has gone, the traffic drives on.
    npc.step(8, alone({ x: 0, z: -130 }));
    expect(car.s).toBeGreaterThan(200);
  });

  it("leaves a police car beside the lane alone", () => {
    const police = { x: 5, z: -200, heading: Math.PI, speed: 0, ...box };
    const { npc, car } = following(police);
    npc.step(8, alone({ x: 0, z: -130, police: [police] }));
    expect(car.s).toBeGreaterThan(200);
  });

  it("puts no new traffic car within 25 m of the police car", () => {
    const spawned = (police?: ViewOfOne["police"]) => {
      const npc = createNpcSimulation(straight(), {
        // Two places: 20 m and 25 m from the player.
        carRing: { min: 20, max: 30, despawn: 200, target: 1 },
        pedestrianRing: nobody,
      });
      npc.step(DT, alone({ x: 0, z: -100, police }));
      return npc.cars.length;
    };
    expect(spawned()).toBe(1);
    expect(spawned([{ x: 0, z: -97.5, heading: 0, speed: 0, ...box }])).toBe(0);
    expect(spawned([{ x: 26, z: -97.5, heading: 0, speed: 0, ...box }])).toBe(1);
  });

  it("makes people jump aside from it and never stand under it", () => {
    const graph = town();
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(DT, alone({ x: 0, z: 0 }));
    const [one, two] = npc.pedestrians;
    if (!one || !two) throw new Error("no people");
    const state = (id: number) => npc.states().pedestrians.find((person) => person.id === id);
    const there = pedestrianPose(graph.walk, one);
    // A standing police car scares nobody.
    const police = { x: there.x, z: there.z - 6, heading: 0, speed: 0, ...box };
    npc.step(DT, alone({ x: 0, z: 0, police: [police] }));
    expect(state(one.id)?.state).toBe("walk");
    npc.step(DT, alone({ x: 0, z: 0, police: [{ ...police, speed: 30 / 3.6 }] }));
    expect(state(one.id)?.state).toBe("flee");
    expect(npc.events.map(({ kind, id }) => [kind, id])).toEqual([["flee", one.id]]);

    const here = pedestrianPose(graph.walk, two);
    const onTop = { x: here.x + 0.2, z: here.z, heading: 0, speed: 0, ...box };
    npc.step(0.3, alone({ x: 0, z: 0, police: [onTop] }));
    const moved = pedestrianPose(graph.walk, two);
    expect(circleOutOfBox(moved.x, moved.z, PERSON_RADIUS, onTop)).toBeUndefined();
  });
});
