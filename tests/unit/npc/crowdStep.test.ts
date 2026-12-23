// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026 (A-59): a crowd keeps apart as a few people do, small groups stay together, and the
// player's car never touches anyone in a crowd (REQ-031).
import { describe, expect, it } from "vitest";
import { CAR_LENGTH, CAR_WIDTH } from "../../../src/car/spec";
import { circleOutOfBox } from "../../../src/npc/collision";
import {
  PERSONAL_SPACE,
  PERSON_RADIUS,
  createPedestrian,
  pedestrianPose,
  stepPedestrians,
  type Pedestrian,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { createRng } from "../../../src/npc/rng";
import { graphOf, walkGraph } from "./fixtures";

const DT = 1 / 30;

function world(change: Partial<PedestrianWorld> = {}): PedestrianWorld {
  return {
    random: () => 0.9,
    insideFootprint: () => false,
    cars: [],
    pushers: [],
    boxes: [],
    ...change,
  };
}

/** One straight path from (0, 0) east to (100, 0). */
const { walk } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });

describe("a crowd (REQ-026)", () => {
  it("pushes exactly the pairs that are too close, whatever the number of people", () => {
    const rng = createRng(3);
    // 180 people standing on 100 m of path, on both sides of x = 0 and z = 0.
    const people = Array.from({ length: 180 }, (_, id) =>
      createPedestrian(id, 0, rng.range(0, 100), true, 0, rng.range(-3, 3), 0),
    );
    const poses = people.map((person) => pedestrianPose(walk, person));
    const expected = people.map(() => ({ x: 0, z: 0 }));
    let pairs = 0;
    poses.forEach((a, i) => {
      poses.forEach((b, j) => {
        const distance = Math.hypot(a.x - b.x, a.z - b.z);
        if (i === j || distance >= PERSONAL_SPACE) return;
        pairs++;
        const share = (PERSONAL_SPACE - distance) / 2 / distance;
        const push = expected[i] as { x: number; z: number };
        push.x += (a.x - b.x) * share;
        push.z += (a.z - b.z) * share;
      });
    });
    expect(pairs).toBeGreaterThan(40);
    stepPedestrians(walk, people, DT, world());
    people.forEach((person, i) => {
      const { x = 0, z = 0 } = expected[i] ?? {};
      const strength = Math.max(1, Math.hypot(x, z) / 1.5);
      expect(person.pushX).toBeCloseTo(x / strength, 9);
      expect(person.pushZ).toBeCloseTo(z / strength, 9);
    });
  });

  it.each([20, 50, 200])("is never touched by a car at %i km/h", (kmh) => {
    const rng = createRng(5);
    const people = Array.from({ length: 60 }, (_, id) =>
      createPedestrian(id, 0, rng.range(20, 95), rng.next() < 0.5, 1.3, rng.range(0.3, 0.6), 0),
    );
    const speed = kmh / 3.6;
    let touched = 0;
    for (let step = 1; step * DT * speed < 110; step++) {
      const car = { x: step * DT * speed - 5, z: 0.4, heading: Math.PI / 2, speed };
      const box = { ...car, halfLength: CAR_LENGTH / 2, halfWidth: CAR_WIDTH / 2 };
      stepPedestrians(walk, people, DT, world({ playerCar: car, boxes: [box] }));
      for (const person of people) {
        const { x, z } = pedestrianPose(walk, person);
        if (circleOutOfBox(x, z, PERSON_RADIUS, box)) touched++;
      }
    }
    expect(touched).toBe(0);
  });
});

describe("the way at a corner (A-59)", () => {
  // From (0, 0) east to (100, 0), then either south to (100, 100) or north to (100, -100).
  const fork = graphOf([], {
    xz: [0, 0, 1000, 0, 1000, 1000, 1000, -1000],
    e: [0, 1, 0, 1, 2, 0, 1, 3, 0],
  }).walk;
  const taken = (random: number, busy?: readonly number[]) => {
    const person = createPedestrian(1, 0, 99.99, true, 1.3, 0.5, 0);
    stepPedestrians(fork, [person], DT, world({ random: () => random, ...(busy && { busy }) }));
    return person.edge;
  };

  it("is chosen by how busy each path is", () => {
    expect([taken(0.74, [1, 3, 1]), taken(0.76, [1, 3, 1])]).toEqual([1, 2]);
    expect([taken(0.24, [1, 1, 3]), taken(0.26, [1, 1, 3])]).toEqual([1, 2]);
  });

  it("leads back where the next path is quieter, as often as it is quieter", () => {
    // Both ways on have a third of the people: one in three walks on, the others turn round.
    const quieter = (random: number) => {
      const person = createPedestrian(1, 0, 99.99, true, 1.3, 0.5, 0);
      const picks = [0.1, random];
      const given = world({ random: () => picks.shift() ?? 0.9, busy: [3, 1, 1] });
      stepPedestrians(fork, [person], DT, given);
      return [person.edge, person.forward];
    };
    expect(quieter(0.33)).toEqual([1, true]);
    expect(quieter(0.34)).toEqual([0, false]);
  });

  it("never leads back from a crossing, however busy the street is", () => {
    // Vertex 1 of the block has a crossing (edge 4), taken below the crossing chance.
    const { walk: block } = walkGraph();
    const person = createPedestrian(1, 0, 39.99, true, 1.3, 0.5, 0);
    const picks = [0.1, 0.1];
    const given = world({ random: () => picks.shift() ?? 0.99, busy: [3, 3, 3, 3, 1, 1] });
    stepPedestrians(block, [person], DT, given);
    expect([person.edge, person.forward]).toEqual([4, true]);
  });

  it("is an even choice when nothing is known of the paths", () => {
    expect([taken(0.49), taken(0.51)]).toEqual([1, 2]);
  });
});

describe("a small group (A-59)", () => {
  const { walk: block } = walkGraph();
  const pair = (t: number, lag = 0): [Pedestrian, Pedestrian] => {
    const first = createPedestrian(1, 0, t, true, 1.3, 0.5, 0);
    const second = createPedestrian(2, 0, t - lag, true, 1.3, -0.3, 0);
    second.mate = first;
    return [first, second];
  };
  const run = (people: Pedestrian[], seconds: number, given = world()) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) stepPedestrians(block, people, DT, given);
  };

  it("takes the same turn as the first, whatever the random numbers say", () => {
    const [first, second] = pair(38);
    // The first picks the crossing (0.1), the second would pick the path (0.9).
    const picks = [0.1, 0.1];
    run([first, second], 3, world({ random: () => picks.shift() ?? 0.9 }));
    expect([first.edge, first.forward]).toEqual([4, true]);
    expect([second.edge, second.forward]).toEqual([4, true]);
    expect(second.t).toBeCloseTo(first.t, 6);
  });

  it("turns round together with the first", () => {
    const [first, second] = pair(38, 1);
    // At the corner the first turns back (0.9), the second would walk on (0.1).
    const picks = [0.9, 0.5, 0.9];
    const given = world({ random: () => picks.shift() ?? 0.1, busy: [3, 1, 1, 1, 1, 1] });
    run([first, second], 1.7, given);
    expect([first.edge, first.forward]).toEqual([0, false]);
    expect([second.edge, second.forward]).toEqual([0, true]);
    run([first, second], 1.5, given);
    expect([second.edge, second.forward]).toEqual([0, false]);
  });

  it("catches up with the first after a stop, and slows down when ahead", () => {
    const [first, second] = pair(10, 3);
    run([first, second], 2);
    expect(first.t - second.t).toBeLessThan(2.4);
    run([first, second], 14);
    expect(Math.abs(first.t - second.t)).toBeLessThan(0.3);
    const [late, early] = pair(10, -2);
    run([late, early], 2);
    expect(early.t - late.t).toBeLessThan(1.6);
  });

  it("keeps the place of the third behind the others", () => {
    const [first] = pair(10);
    const third = createPedestrian(3, 0, 9.1, true, 1.3, 0.1, 0);
    third.mate = first;
    third.back = 0.9;
    run([first, third], 5);
    expect(first.t - third.t).toBeCloseTo(0.9, 6);
  });

  it("walks on alone once the first is on another path", () => {
    const [first, second] = pair(10);
    first.edge = 2;
    first.t = 0;
    run([second], 1);
    expect(second.t).toBeCloseTo(11.3, 6);
    // At the corner it picks its own way: the first is not on a path from there.
    second.t = 39.9;
    run([second], 0.2);
    expect(second.edge).toBe(1);
  });
});
