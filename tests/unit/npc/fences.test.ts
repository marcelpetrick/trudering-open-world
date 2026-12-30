// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-018, CR-09: nobody in the street goes through a fence that stands, whatever pushes them.
import { describe, expect, it } from "vitest";
import {
  PERSON_RADIUS,
  createPedestrian,
  pedestrianPose,
  stepPedestrians,
  type Pedestrian,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { createFenceBetween, type FenceBetween } from "../../../src/street/fenceBetween";
import type { Stretch } from "../../../src/street/barriers";
import { alone } from "./alone";
import { graphOf } from "./fixtures";

const DT = 1 / 30;
/** One straight path from (0, 0) east to (400, 0). */
const paths = graphOf([], { xz: [0, 0, 4000, 0], e: [0, 1, 0] });
const { walk } = paths;
type Line = readonly [x: number, z: number];
const fence = (p: readonly Line[], standing?: readonly Stretch[]): FenceBetween =>
  createFenceBetween({ hedges: [], fences: [{ p, h: 1 }] }, () =>
    standing ? [{ barrier: { ref: 0, from: [0, 0], to: [0, 0], standing } }] : [],
  );
const world = (change: Partial<PedestrianWorld> = {}): PedestrianWorld => ({
  ...{ random: () => 0.5, insideFootprint: () => false, cars: [], pushers: [], boxes: [] },
  ...change,
});
const person = (change: Partial<Pedestrian> = {}): Pedestrian => ({
  ...createPedestrian(1, 0, 50, true, 1.3, 0, 7),
  ...change,
});

describe("a push beside a fence", () => {
  const south = [
    [0, 0.5],
    [400, 0.5],
  ] as const;
  /** The farthest place to the south while the player presses from the north. */
  function pressed(fenceBetween?: FenceBetween) {
    const one = person();
    let far = -Infinity;
    for (let i = 0; i < 90; i++) {
      const { x, z } = pedestrianPose(walk, one);
      const pushers = [{ x, z: z - 0.2, radius: 0.3 }];
      stepPedestrians(walk, [one], DT, world({ pushers, fenceBetween }));
      far = Math.max(far, pedestrianPose(walk, one).z);
    }
    return { far, one };
  }

  it("ends at the fence, and they are free again after it", () => {
    expect(pressed().far).toBeGreaterThan(1);
    const { far, one } = pressed(fence(south));
    expect(far).toBeLessThanOrEqual(0.5);
    expect(far).toBeGreaterThan(0.2);
    for (let i = 0; i < 90; i++)
      stepPedestrians(walk, [one], DT, world({ fenceBetween: fence(south) }));
    const { x, z } = pedestrianPose(walk, one);
    expect(x).toBeGreaterThan(51);
    expect(Math.abs(z)).toBeLessThan(0.3);
  });

  it("goes on through an opening that a car has torn", () => {
    expect(pressed(fence(south, [[0, 20]])).far).toBeGreaterThan(1);
  });

  it("does not take a jump through it that began on the free side", () => {
    // The fence begins in the way of the jump, 1 m farther along the path.
    const one = person({ fleeing: 1.2, jumpX: 5, jumpZ: 5 });
    const bar = fence([
      [51, -9],
      [51, 9],
    ]);
    for (let i = 0; i < 12; i++) stepPedestrians(walk, [one], DT, world({ fenceBetween: bar }));
    expect(pedestrianPose(walk, one).x).toBeLessThan(51);
  });
});

describe("somebody behind a fence beside their path", () => {
  const beside = fence([
    [60, 0.7],
    [90, 0.7],
  ]);

  it("walks on after a jump aside past the end of the fence, and is on the path again after it", () => {
    // The jump has ended on the far side of the line of the fence, before its first post.
    const one = person({ t: 59.6, dodgeZ: 1.5 });
    let far = -Infinity;
    for (let i = 0; i < 40 / DT; i++) {
      stepPedestrians(walk, [one], DT, world({ fenceBetween: beside }));
      const { x, z } = pedestrianPose(walk, one);
      if (x > 60 && x < 90) far = Math.max(far, z);
    }
    expect(far).toBeGreaterThan(0.7);
    const { x, z } = pedestrianPose(walk, one);
    expect(x).toBeGreaterThan(95);
    expect(Math.abs(z)).toBeLessThan(0.3);
  });

  it("walks along it, never through it", () => {
    const one = person({ t: 70, dodgeZ: 1.2 });
    for (let i = 0; i < 10 / DT; i++) {
      stepPedestrians(walk, [one], DT, world({ fenceBetween: beside }));
      const { x, z } = pedestrianPose(walk, one);
      if (x < 90) expect(z).toBeGreaterThan(0.7);
    }
    expect(pedestrianPose(walk, one).x).toBeGreaterThan(80);
  });

  it("does not walk into a thing that stands behind the fence", () => {
    const one = person({ t: 70, dodgeZ: 1.2 });
    const thing = { x: 74, z: 1.2, heading: 0, halfLength: 0.45, halfWidth: 0.5 };
    let nearest = Infinity;
    for (let i = 0; i < 4 / DT; i++) {
      stepPedestrians(walk, [one], DT, world({ boxes: [thing], fenceBetween: beside }));
      const { x, z } = pedestrianPose(walk, one);
      expect(z).toBeGreaterThan(0.7);
      nearest = Math.min(nearest, 73.5 - x);
    }
    expect(nearest).toBeGreaterThan(0.2);
  });

  it("stays where they are while the corner of a car rolls right before them, and else goes on", () => {
    /** Where they are after one step close to the fence, with the car `room` m before their body. */
    const after = (room: number) => {
      const one = person({ t: 70, dodgeZ: 0.72 });
      // People keep 5 cm to a car.
      const x = 70 + PERSON_RADIUS + 0.05 + room + 2;
      const rolls = { x, z: 1.6, heading: Math.PI / 2, halfLength: 2, halfWidth: 0.8, speed: 5 };
      stepPedestrians(walk, [one], DT, world({ boxes: [rolls], fenceBetween: beside }));
      return pedestrianPose(walk, one);
    };
    // A step is 1.3 m/s / 30 = 0.043 m long.
    const [stays, goes] = [after(0.03), after(0.1)];
    expect([stays.x, stays.z]).toEqual([70, 0.72]);
    expect(goes.x).toBeCloseTo(70 + 1.3 * DT, 6);
    expect(goes.z).toBeCloseTo(0.72, 6);
  });
});

describe("the crowd and the fences", () => {
  // A path of 80 m each way from a corner; a fence closes the one to the east.
  const corner = graphOf([], {
    xz: [-800, 0, 0, 0, 800, 0, 0, 800],
    e: [0, 1, 0, 1, 2, 0, 1, 3, 0],
  });
  const across = fence([
    [40, -9],
    [40, 9],
  ]);
  const crowd = (fenceBetween?: FenceBetween) =>
    createNpcSimulation(corner, {
      seed: 4,
      pedestrianRing: { min: 0, max: 180, despawn: 400, target: 60 },
      ...{ fenceBetween },
    });
  const view = { x: 0, z: 100 };

  it("nobody starts on a closed path or takes one", () => {
    const free = crowd();
    free.step(0, alone(view));
    expect(free.pedestrians.some(({ edge }) => edge === 1)).toBe(true);
    const npc = crowd(across);
    for (let i = 0; i < 60 / DT; i++) {
      npc.step(DT, alone(view));
      expect(npc.pedestrians.some(({ edge }) => edge === 1)).toBe(false);
    }
    expect(npc.pedestrians.length).toBeGreaterThan(10);
  });

  it("takes in nobody from the bus on a closed path or from behind a fence", () => {
    const guest = (x: number, z: number) => ({
      ...{ id: 900, x, z, heading: 0, pace: 0, phase: 0, look: 5, arm: 0 },
    });
    const npc = crowd(
      fence([
        [-60, 1],
        [40, 1],
        [40, -9],
      ]),
    );
    expect(npc.adopt(guest(20, 0), 1, 20, true)).toBe(false);
    expect(npc.adopt(guest(-50, 1.4), 0, 30, true)).toBe(false);
    expect(npc.adopt(guest(-50, 0.9), 0, 30, true)).toBe(true);
  });
});
