// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  createPedestrian,
  pedestrianPose,
  stepPedestrians,
  type Pedestrian,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { walkGraph } from "./fixtures";

const DT = 1 / 30;
const { walk } = walkGraph();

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

function person(edge: number, t: number, forward: boolean, change: Partial<Pedestrian> = {}) {
  return { ...createPedestrian(1, edge, t, forward, 1.5, 0.4, 7), ...change };
}

function run(
  people: Pedestrian[],
  seconds: number,
  given = world(),
  watch: () => void = () => undefined,
) {
  for (let step = 0; step < Math.round(seconds / DT); step++) {
    stepPedestrians(walk, people, DT, given);
    watch();
  }
}

describe("pedestrians", () => {
  it("walk along a path on its right-hand side, facing where they go", () => {
    const walker = person(0, 0, true);
    run([walker], 2);
    // Edge 0 runs east from (0,0) to (40,0); the right of eastwards is +z.
    expect(walker.t).toBeCloseTo(3, 9);
    const pose = pedestrianPose(walk, walker);
    expect(pose.x).toBeCloseTo(3, 9);
    expect(pose.z).toBeCloseTo(0.4, 9);
    expect(pose.heading).toBeCloseTo(Math.PI / 2, 9);
    expect(walker.phase).toBeGreaterThan(0);
  });

  it("go on to another path at a corner instead of turning back", () => {
    // From vertex 1, edge 1 leads south to (40,40); edge 4 is the crossing.
    const walker = person(0, 39, true);
    run([walker], 2);
    expect([walker.edge, walker.forward]).toEqual([1, true]);
  });

  it("sometimes take the crossing", () => {
    const walker = person(0, 39, true);
    run([walker], 2, world({ random: () => 0.1 }));
    expect([walker.edge, walker.forward]).toEqual([4, true]);
  });

  it("turn around at a dead end", () => {
    const walker = person(5, 39, true);
    run([walker], 2);
    expect([walker.edge, walker.forward]).toEqual([5, false]);
  });

  it("wait at a crossing while a car comes and cross when it has passed", () => {
    const walker = person(0, 39.5, true);
    const car = { x: 40, z: -20, speed: 8 };
    const cars = [car];
    run([walker], 1, world({ random: () => 0.1, cars }));
    expect([walker.edge, walker.t, walker.waited > 0]).toEqual([4, 0, true]);
    car.z = -200;
    run([walker], 1, world({ random: () => 0.1, cars }));
    expect([walker.edge, walker.waited]).toEqual([4, 0]);
    expect(walker.t).toBeGreaterThan(1);
  });

  it("cross anyway after waiting too long", () => {
    const walker = person(4, 0, true, { waited: 0.01 });
    run([walker], 9, world({ cars: [{ x: 40, z: -5, speed: 5 }] }));
    expect(walker.t).toBeGreaterThan(0);
  });

  it("keep apart when they meet", () => {
    const east = person(0, 10, true);
    const west = { ...person(0, 14, false), id: 2 };
    let closest = Infinity;
    run([east, west], 4, world(), () => {
      const a = pedestrianPose(walk, east);
      const b = pedestrianPose(walk, west);
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    });
    expect(closest).toBeGreaterThan(0.6);
  });

  it("step aside for the player and let the push fade", () => {
    const walker = person(0, 10, true, { speed: 0 });
    const before = pedestrianPose(walk, walker);
    run([walker], DT, world({ pushers: [{ x: before.x, z: before.z - 0.2, radius: 0.3 }] }));
    const pushed = pedestrianPose(walk, walker);
    expect(pushed.z - before.z).toBeGreaterThan(0.3);
    run([walker], 5);
    expect(Math.hypot(walker.pushX, walker.pushZ)).toBeLessThan(0.01);
  });

  it("are pushed out of the player's car", () => {
    const walker = person(0, 10, true, { speed: 0 });
    // The car lies along x and reaches to z = 0.3, 0.1 m short of the person.
    const box = { x: 10, z: -0.6, heading: Math.PI / 2, halfLength: 2, halfWidth: 0.9 };
    run([walker], DT, world({ boxes: [box] }));
    const pose = pedestrianPose(walk, walker);
    expect(pose.z).toBeGreaterThan(0.6 - 1e-9);
  });

  it("never stand inside a building", () => {
    const walker = person(0, 10, true, { speed: 0 });
    const inside = (_: number, z: number) => z > 0.2;
    run([walker], DT, world({ insideFootprint: inside }));
    const pose = pedestrianPose(walk, walker);
    expect(inside(pose.x, pose.z)).toBe(false);
    expect([walker.side, walker.pushX, walker.pushZ]).toEqual([0, 0, 0]);
  });

  it("turn back where the path itself would lead into a building", () => {
    const walker = person(0, 10, true, { side: 0 });
    const inside = (x: number) => x > 10.02;
    run([walker], DT, world({ insideFootprint: inside }));
    expect([walker.edge, walker.forward]).toEqual([0, false]);
    expect(walker.t).toBeCloseTo(30, 9);
    expect(inside(pedestrianPose(walk, walker).x)).toBe(false);
  });

  it("cap a strong push", () => {
    const walker = person(0, 10, true, { speed: 0, pushX: 5, pushZ: 0 });
    run([walker], DT);
    expect(Math.hypot(walker.pushX, walker.pushZ)).toBeCloseTo(1.5, 9);
  });

  it("separate two people standing on the same spot", () => {
    const a = person(0, 10, true, { speed: 0, side: 0 });
    const b = { ...person(0, 10, true, { speed: 0, side: 0 }), id: 2 };
    run([a, b], DT);
    const pa = pedestrianPose(walk, a);
    const pb = pedestrianPose(walk, b);
    expect(Math.hypot(pa.x - pb.x, pa.z - pb.z)).toBeGreaterThan(0.5);
  });
});
