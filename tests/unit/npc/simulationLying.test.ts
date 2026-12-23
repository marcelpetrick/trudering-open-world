// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: a felled trunk on the street and a shoved parked car are in the way of the traffic.
import { describe, expect, it } from "vitest";
import { circleOutOfBox, type Box } from "../../../src/npc/collision";
import { PERSON_RADIUS, pedestrianPose } from "../../../src/npc/pedestrians";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { BLOCKED_PASS_SECONDS, halfLength } from "../../../src/npc/traffic";
import { graphOf, lane, straight, town } from "./fixtures";

const DT = 1 / 30;
const nobody = { min: 20, max: 100, despawn: 200, target: 0 };
const trunk = (x: number, z: number): Box => ({
  ...{ x, z, heading: Math.PI / 2 },
  ...{ halfLength: 0.9, halfWidth: 0.4 },
});

describe("what lies on the street (REQ-059)", () => {
  it("stops the traffic, until it is cleared away", () => {
    const npc = createNpcSimulation(straight(), {
      carRing: { min: 40, max: 150, despawn: 400, target: 1 },
      pedestrianRing: nobody,
    });
    npc.step(DT, { x: 0, z: -130 });
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    Object.assign(car, { s: 140, speed: 50 / 3.6 });
    const lying = [trunk(-1.8, -200), trunk(0, -200), trunk(1.8, -200)];
    npc.step(3 * BLOCKED_PASS_SECONDS + 10, { x: 0, z: -130, lying });
    expect(car.speed).toBeLessThan(0.1);
    // It stops close before it, and not in it.
    const gap = 200 - 0.4 - (car.s + halfLength(car));
    expect(gap).toBeGreaterThan(1);
    expect(gap).toBeLessThan(4);
    expect(npc.events).toEqual([]);
    npc.step(8, { x: 0, z: -130, lying: [trunk(6, -200)] });
    expect(car.s).toBeGreaterThan(200);
  });

  it("is passed by the traffic when it leaves the other lane free", () => {
    const lanes = [0, -3].map((x, id) => {
      const way = [[x, 0] as const, [x, -400] as const];
      return lane(id === 0 ? way : way.toReversed(), 50, [], { to: id });
    });
    const npc = createNpcSimulation(graphOf(lanes), {
      carRing: { min: 40, max: 150, despawn: 400, target: 1 },
      pedestrianRing: nobody,
    });
    npc.step(DT, { x: 0, z: -130 });
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    Object.assign(car, { lane: 0, s: 160, speed: 50 / 3.6 });
    const view = { x: 0, z: -130, lying: [trunk(0.6, -200)] };
    npc.step(BLOCKED_PASS_SECONDS, view);
    expect(car.s).toBeLessThan(200);
    npc.step(12, view);
    expect(car.s).toBeGreaterThan(205);
    expect(npc.events).toMatchObject([{ kind: "pass", id: car.id }]);
  });

  it("keeps new cars 25 m away and people out of it", () => {
    const spawned = (lying: readonly Box[]) => {
      const npc = createNpcSimulation(straight(), {
        carRing: { min: 20, max: 30, despawn: 200, target: 1 },
        pedestrianRing: nobody,
      });
      npc.step(DT, { x: 0, z: -100, lying });
      return npc.cars.length;
    };
    expect(spawned([])).toBe(1);
    expect(spawned([trunk(90, 0), trunk(0, -97.5)])).toBe(0);
    expect(spawned([trunk(26, -97.5)])).toBe(1);

    const graph = town();
    const npc = createNpcSimulation(graph, { seed: 4 });
    npc.step(DT, { x: 0, z: 0 });
    const [person] = npc.pedestrians;
    if (!person) throw new Error("no people");
    const here = pedestrianPose(graph.walk, person);
    const onTop = trunk(here.x + 0.2, here.z);
    npc.step(DT, { x: 0, z: 0, lying: [onTop] });
    const moved = pedestrianPose(graph.walk, person);
    expect(circleOutOfBox(moved.x, moved.z, PERSON_RADIUS, onTop)).toBeUndefined();
  });
});
