// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026, A-59: people walk round what stands in their way, in small steps and apart from each
// other: a tank, a shoved car, a trunk, and the slow and standing cars of the traffic.
import { describe, expect, it } from "vitest";
import { circleOutOfBox, type Box } from "../../../src/cars/collision";
import {
  PERSON_RADIUS,
  createPedestrian,
  pedestrianPose,
  stepPedestrians,
  type Pedestrian,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { graphOf } from "./fixtures";

const DT = 1 / 30;
/** One straight path from (0, 0) east to (100, 0); the right of an eastbound walker is +z. */
const { walk } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });
const box = (x: number, z: number, halfLength: number, halfWidth: number): Box => ({
  ...{ x, z, heading: Math.PI / 2 },
  ...{ halfLength, halfWidth },
});
const tank = box(50, 0, 3.5, 1.6);
const east = (id: number, t: number, side = 0.5, speed = 1.3) =>
  createPedestrian(id, 0, t, true, speed, side, 7);
const world = (change: Partial<PedestrianWorld> = {}): PedestrianWorld => ({
  random: () => 0.9,
  insideFootprint: () => false,
  cars: [],
  pushers: [],
  boxes: [],
  ...change,
});

/** Walks for some seconds; the closest two people, the longest step and the contacts. */
function walkFor(seconds: number, people: Pedestrian[], given: PedestrianWorld, paths = walk) {
  const seen = { near: Infinity, step: 0, touched: 0, wide: 0 };
  const solid = [
    ...given.boxes,
    ...given.cars.filter((car): car is typeof car & Box => "halfLength" in car),
  ];
  let before = people.map((one) => pedestrianPose(paths, one));
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepPedestrians(paths, people, DT, given);
    const now = people.map((one) => pedestrianPose(paths, one));
    now.forEach((a, k) => {
      const was = before[k] ?? a;
      seen.step = Math.max(seen.step, Math.hypot(a.x - was.x, a.z - was.z));
      seen.wide = Math.max(seen.wide, Math.abs(a.z));
      for (const b of now.slice(0, k))
        seen.near = Math.min(seen.near, Math.hypot(a.x - b.x, a.z - b.z));
      if (solid.some((one) => circleOutOfBox(a.x, a.z, PERSON_RADIUS, one))) seen.touched++;
    });
    before = now;
  }
  return seen;
}

describe("people walk round what stands in their way (REQ-026, A-59)", () => {
  it("a stream of people from both sides passes a tank, 0.35 m apart and in small steps", () => {
    const people = Array.from({ length: 24 }, (_, i) =>
      createPedestrian(
        i,
        0,
        5 + 1.6 * i,
        i % 2 === 0,
        1.1 + 0.05 * (i % 10),
        0.35 + 0.02 * (i % 12),
        7,
      ),
    );
    const seen = walkFor(60, people, world({ boxes: [tank] }));
    expect(seen.near).toBeGreaterThanOrEqual(0.35);
    expect(seen.step).toBeLessThanOrEqual(0.3);
    expect(seen.touched).toBe(0);
  });

  it("goes round at walking pace and back to the path", () => {
    const someone = east(1, 40);
    const seen = walkFor(20, [someone], world({ boxes: [tank] }));
    expect(someone.t).toBeGreaterThan(60);
    expect(seen.step).toBeLessThan(0.15);
    // On the near side of the hull, which is 1.6 m wide on each side of the path.
    expect(seen.wide).toBeGreaterThan(1.6 + PERSON_RADIUS);
    expect(seen.wide).toBeLessThan(2.2);
    expect(pedestrianPose(walk, someone).z).toBeCloseTo(0.5, 1);
  });

  it("takes the other side where a house stands, and turns round where both are closed", () => {
    const someone = east(1, 40);
    const oneWall = walkFor(
      20,
      [someone],
      world({ boxes: [tank], insideFootprint: (_, z) => z > 1.7 }),
    );
    expect([someone.t > 55, someone.forward, oneWall.touched]).toEqual([true, true, 0]);
    const other = east(2, 40);
    const walls = walkFor(
      20,
      [other],
      world({ boxes: [tank], insideFootprint: (_, z) => Math.abs(z) > 1.7 }),
    );
    expect([other.forward, walls.touched, walls.step <= 0.3]).toEqual([false, 0, true]);
    // It walks back the way it came.
    expect(pedestrianPose(walk, other).x).toBeLessThan(40);
  });

  it("turns round before a long trunk in pieces and passes a short one", () => {
    const trunk = (from: number, to: number) =>
      Array.from({ length: Math.round((to - from) / 1.5) }, (_, i) =>
        box(50, from + 1.5 * i + 0.75, 0.3, 0.75),
      );
    const [long, short] = [east(1, 40), east(2, 40)];
    // It is in sight after 5.5 s; they do not walk along it first.
    walkFor(8, [long], world({ boxes: trunk(-7.5, 7.5) }));
    walkFor(20, [short], world({ boxes: trunk(-7.5, 3) }));
    expect([long.forward, short.forward, short.t > 55]).toEqual([false, true, true]);
  });

  it("gets out from under a thing that comes to lie on it in steps of at most 0.3 m", () => {
    const someone = east(1, 50);
    const seen = walkFor(0.2, [someone], world({ boxes: [tank] }));
    expect(seen.step).toBeLessThanOrEqual(0.3);
    walkFor(0.5, [someone], world({ boxes: [tank] }));
    const { x, z } = pedestrianPose(walk, someone);
    expect(circleOutOfBox(x, z, PERSON_RADIUS, tank)).toBeUndefined();
  });

  it("two people who meet beside a tank pass each other without waiting", () => {
    // Both go round on the same side, because a house closes the other one.
    const given = world({ boxes: [tank], insideFootprint: (_, z) => z < -1.7 });
    const people = [east(1, 40), createPedestrian(2, 0, 40, false, 1.3, 0.5, 7)];
    const seen = walkFor(22, people, given);
    expect(people.map(({ forward }) => forward)).toEqual([true, false]);
    expect(Math.min(...people.map(({ t }) => t))).toBeGreaterThan(58);
    expect(seen.near).toBeGreaterThan(0.5);
  });

  it("two people of a group who want to change places at a trunk do not stand there for good", () => {
    // A state that locked: each has been pushed to its limit and holds against it.
    const paths = graphOf([], { xz: [0, 0, 231, 266], e: [0, 1, 0] }).walk;
    const heading = Math.atan2(23.1, 26.6) + Math.PI / 2;
    const boxes = Array.from({ length: 8 }, (_, i) => ({
      x: 11.55 + Math.sin(heading) * 1.5 * (i - 3.5),
      z: 13.3 + Math.cos(heading) * 1.5 * (i - 3.5),
      ...{ heading, halfLength: 0.75, halfWidth: 0.25 },
    }));
    const [first, second] = [east(1, 18.14, 0.44), east(2, 18.55, -0.2)];
    Object.assign(first, { pushX: 0.98, pushZ: -1.14, dodgeX: -1.18, dodgeZ: -0.19, detour: true });
    Object.assign(second, {
      pushX: -0.98,
      pushZ: 1.14,
      dodgeX: -0.22,
      dodgeZ: -2.09,
      detour: true,
    });
    second.mate = first;
    second.back = 0;
    let [longest, stood] = [0, 0];
    for (let i = 0; i < 40 / DT; i++) {
      const before = pedestrianPose(paths, first);
      stepPedestrians(paths, [first, second], DT, world({ boxes }));
      const now = pedestrianPose(paths, first);
      stood = Math.hypot(now.x - before.x, now.z - before.z) < 0.005 ? stood + DT : 0;
      longest = Math.max(longest, stood);
    }
    expect(longest).toBeLessThan(7);
  });

  it.each([
    ["in the open", []],
    ["beside a thing", [box(50.5, 2, 1, 0.5)]],
  ])("nobody is pushed closer than 0.35 m to somebody else %s", (_, boxes) => {
    // Two walkers squeeze them from both sides.
    const people = [east(1, 50, 0, 0), east(2, 50.6, 0, 0)];
    const pushers = [49.8, 50.95].map((x) => ({ x, z: 0, radius: 0.3 }));
    const given = world({ boxes, pushers });
    expect(walkFor(DT, people, given).near).toBeGreaterThanOrEqual(0.35);
    expect(walkFor(2, people, given).near).toBeGreaterThanOrEqual(0.35);
  });

  it("nobody is pushed round the corner of a thing into a house", () => {
    const someone = east(1, 49.15, 0.6, 0);
    const house = (_: number, z: number) => z > 0.7;
    const given = world({
      boxes: [box(50, 0, 0.5, 0.5)],
      pushers: [{ x: 48.8, z: 0.6, radius: 0.3 }],
      insideFootprint: house,
    });
    walkFor(DT, [someone], given);
    const { x, z } = pedestrianPose(walk, someone);
    expect(house(x, z)).toBe(false);
  });

  it("comes back to the path round the corner of a house", () => {
    // The corner of the house is between the person and the place on the path.
    const someone = east(1, 50, 0, 1.3);
    Object.assign(someone, { dodgeX: -0.5, dodgeZ: 1.5 });
    const house = (x: number, z: number) => x > 49.6 && x < 58 && z > 0.4 && z < 3;
    const before = pedestrianPose(walk, someone);
    expect(house(before.x, before.z)).toBe(false);
    const seen = walkFor(4, [someone], world({ insideFootprint: house }));
    expect(seen.step).toBeLessThanOrEqual(0.3);
    expect(someone.t).toBeGreaterThan(53);
  });

  it("leaves a thing that comes to lie on it on the side without a house", () => {
    const someone = east(1, 50, 0.5, 0);
    const given = world({ boxes: [tank], insideFootprint: (_, z) => z > 1.7 });
    walkFor(1, [someone], given);
    expect(pedestrianPose(walk, someone).z).toBeLessThan(-1.6 - PERSON_RADIUS);
  });

  it("gives way to a slow vehicle even where somebody else stands close", () => {
    const people = [east(1, 51.2, 0, 0), east(2, 51.6, 0, 0)];
    const house = (x: number) => x > 51.7;
    let touched = 0;
    // The front of the tank comes from 50.7 m to 51 m.
    for (let front = 50.7; front < 51; front += 0.9 * DT) {
      const boxes = [{ ...tank, x: front - 3.5, speed: 0.9 }];
      stepPedestrians(walk, people, DT, world({ boxes, insideFootprint: house }));
      for (const one of people) {
        const { x, z } = pedestrianPose(walk, one);
        if (boxes.some((hull) => circleOutOfBox(x, z, PERSON_RADIUS, hull))) touched++;
      }
    }
    expect(touched).toBe(0);
  });

  it("turns a corner without a jump", () => {
    // East for 10 m, then north or back; the offset to the right turns with the path.
    const corner = graphOf([], { xz: [0, 0, 100, 0, 100, 300], e: [0, 1, 0, 1, 2, 0] }).walk;
    const someone = createPedestrian(1, 0, 5, true, 1.3, 0.6, 7);
    const seen = walkFor(10, [someone], world(), corner);
    expect(someone.edge).toBe(1);
    expect(seen.step).toBeLessThan(0.12);
  });
});

describe("people and the cars of the traffic (REQ-026, A-59)", () => {
  const car = (x: number, z: number, speed: number) => ({ ...box(x, z, 2.1, 0.9), speed });

  it("walk round a standing and a slow car, not through it", () => {
    for (const speed of [0, 0.9]) {
      const someone = east(1, 40);
      const seen = walkFor(20, [someone], world({ cars: [car(50, 0.4, speed)] }));
      expect([seen.touched, someone.t > 55]).toEqual([0, true]);
    }
  });

  it("stop beside a car that drives past instead of walking into it", () => {
    const someone = east(1, 48.5);
    const across = { ...car(50.5, 0.5, 5), heading: 0 };
    const seen = walkFor(0.8, [someone], world({ cars: [across] }));
    expect(seen.touched).toBe(0);
    walkFor(3, [someone], world());
    expect(someone.t).toBeGreaterThan(51);
  });

  it("nobody stands between cars and a house for longer than 7 s", () => {
    // Two cars at a corner: somebody who creeps along between them gets nowhere either.
    const corner = graphOf([], {
      xz: [0, 0, 500, 0, 520, 60, 520, 400],
      e: [0, 1, 0, 1, 2, 1, 2, 3, 0],
    }).walk;
    const cars = [
      { ...car(51.41, 2.52, 0), heading: 2.76 },
      { ...car(48.21, -0.3, 0), heading: 2.56 },
    ];
    const given = world({ cars, insideFootprint: (x, z) => z > 3 && x < 47.5 });
    const someone = east(1, 42);
    let [longest, stood, before] = [0, 0, pedestrianPose(corner, someone)];
    for (let i = 0; i < 40 / DT; i++) {
      stepPedestrians(corner, [someone], DT, given);
      const now = pedestrianPose(corner, someone);
      stood = Math.hypot(now.x - before.x, now.z - before.z) < 0.005 ? stood + DT : 0;
      longest = Math.max(longest, stood);
      before = now;
    }
    expect(longest).toBeLessThan(7);
  });

  it("somebody who gets nowhere for a while turns round", () => {
    // A car that rolls on the spot: nobody walks round a moving car, and it never leaves.
    const someone = east(1, 48);
    walkFor(12, [someone], world({ cars: [{ ...car(50.5, 0.5, 5), heading: 0 }] }));
    expect(someone.forward).toBe(false);
    expect(pedestrianPose(walk, someone).x).toBeLessThan(47);
  });
});
