// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  PERSON_RADIUS,
  createPedestrian,
  pedestrianPose,
  stepPedestrians,
  type Pedestrian,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { graphOf, walkGraph } from "./fixtures";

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

  it("REQ-026 wait at the red light however long it lasts, and cross at green", () => {
    let light: "red" | "green" = "red";
    const asked = new Set<number>();
    const walkLight = (edge: number) => {
      asked.add(edge);
      return light;
    };
    const walker = person(0, 39.5, true);
    // The car keeps rolling beside the crossing: at green it is its turn to wait.
    const near = world({ random: () => 0.1, walkLight, cars: [{ x: 40, z: -5, speed: 5 }] });
    run([walker], 30, near);
    expect([walker.edge, walker.t, [...asked]]).toEqual([4, 0, [4]]);
    light = "green";
    run([walker], 1, near);
    expect([walker.edge, walker.waited]).toEqual([4, 0]);
    expect(walker.t).toBeGreaterThan(1);
    // Red again: whoever is on the road goes on.
    light = "red";
    run([walker], 1, near);
    expect(walker.t).toBeGreaterThan(2);
  });

  it("REQ-026 do not stop in the middle of a crossing in two halves when the light turns red", () => {
    const { walk: halves } = graphOf([], {
      xz: [0, 0, 100, 0, 150, 0, 200, 0],
      e: [0, 1, 0, 1, 2, 1, 2, 3, 1],
    });
    const walker = person(1, 4.9, true);
    for (let i = 0; i < 30; i++)
      stepPedestrians(halves, [walker], DT, world({ walkLight: () => "red" }));
    expect([walker.edge, walker.waited]).toEqual([2, 0]);
    expect(walker.t).toBeGreaterThan(1);
  });

  it("REQ-026 wait at red between two crossings round a corner, which have lights of their own", () => {
    const { walk: round } = graphOf([], {
      xz: [0, 0, 100, 0, 150, 0, 150, 50],
      e: [0, 1, 0, 1, 2, 1, 2, 3, 1],
    });
    const asked: [number, number][] = [];
    const goesOn = (from: number, to: number) => {
      asked.push([from, to]);
      return false;
    };
    const walkLight = Object.assign(() => "red" as const, { goesOn });
    const walker = person(1, 4.9, true);
    for (let i = 0; i < 30; i++) stepPedestrians(round, [walker], DT, world({ walkLight }));
    expect([walker.edge, walker.t, walker.waited > 0.9]).toEqual([2, 0, true]);
    expect(asked).toEqual([[1, 2]]);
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
    run([walker], 3 * DT, world({ pushers: [{ x: before.x, z: before.z - 0.2, radius: 0.3 }] }));
    const pushed = pedestrianPose(walk, walker);
    expect(pushed.z - before.z).toBeGreaterThan(0.3);
    run([walker], 5);
    expect(Math.hypot(walker.pushX, walker.pushZ)).toBeLessThan(0.01);
  });

  it("step along positive x when the player stands at the same spot", () => {
    const walker = person(0, 10, true, { speed: 0 });
    run([walker], DT, world({ pushers: [{ x: 10, z: 0.4, radius: 0.3 }] }));
    expect([walker.pushX, walker.pushZ]).toEqual([0.3 + PERSON_RADIUS, 0]);
  });

  it("drop a push into a building while keeping the walking lane offset", () => {
    const walker = person(0, 10, true, { speed: 0 });
    run(
      [walker],
      DT,
      world({
        pushers: [{ x: 10, z: 0.2, radius: 0.3 }],
        insideFootprint: (_, z) => z > 0.5,
      }),
    );
    expect([walker.side, walker.pushX, walker.pushZ]).toEqual([0.4, 0, 0]);
    expect(pedestrianPose(walk, walker)).toEqual({ x: 10, z: 0.4, heading: Math.PI / 2 });
  });

  it("finish a started greeting while the walker is absent", () => {
    const walker = person(0, 10, true);
    run([walker], DT, world({ walkers: [{ x: 10, z: 0.1 }] }));
    run([walker], DT);
    expect(walker.greeting).toBeCloseTo(1.6 - 2 * DT, 12);
    expect(pedestrianPose(walk, walker)).toEqual({ x: 10, z: 0.4, heading: Math.PI });
  });

  it("keeps a stationary pedestrian at the point of a zero-length edge", () => {
    const { walk: point } = graphOf([], { xz: [60, 80], e: [0, 0, 0] });
    const walker = person(0, 0, true, { speed: 0 });
    expect(pedestrianPose(point, walker)).toEqual({ x: 6, z: 8, heading: 0 });
  });

  it("does not look for ever where all paths have no length, and passes one on its way (REQ-080)", () => {
    // Two paths between two vertices at the same place, and nothing else.
    const { walk: dots } = graphOf([], { xz: [60, 80, 60, 80], e: [0, 1, 0, 0, 1, 0] });
    const walker = person(0, 0, true);
    let asked = 0;
    const random = () => {
      if (++asked > 100) throw new Error("looks for ever");
      return 0.5;
    };
    stepPedestrians(dots, [walker], DT, world({ random }));
    // Each of the 8 choices takes one number.
    expect([walker.edge, walker.t, asked]).toEqual([0, 0, 8]);
    const { walk: way } = graphOf([], {
      xz: [0, 0, 100, 0, 100, 0, 200, 0],
      e: [0, 1, 0, 1, 2, 0, 2, 3, 0],
    });
    const other = person(0, 9.99, true);
    stepPedestrians(way, [other], DT, world({ random: () => 0.5 }));
    expect(other.edge).toBe(2);
    expect(other.t).toBeGreaterThan(0);
  });

  it("waits at a zero-length crossing when a moving car is near its single point", () => {
    const { walk: paths } = graphOf([], { xz: [0, 0, 400, 0], e: [0, 1, 0, 1, 1, 1] });
    const walker = person(0, 39.99, true);
    stepPedestrians(paths, [walker], DT, world({ cars: [{ x: 40, z: -5, speed: 5 }] }));
    expect([walker.edge, walker.t, walker.waited]).toEqual([1, 0, DT]);
  });

  it("uses the nearest exit when every side of the car is inside a building", () => {
    const walker = person(0, 10, true, { speed: 0, side: 0 });
    run(
      [walker],
      0.3,
      world({
        boxes: [{ x: 10, z: 0, heading: 0, halfLength: 2, halfWidth: 0.9 }],
        insideFootprint: (x, z) => Math.abs(x - 10) >= 0.9 || Math.abs(z) >= 2,
      }),
    );
    const pose = pedestrianPose(walk, walker);
    expect([pose.x, pose.z]).toEqual([11.25, 0]);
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

  it("push a neighbour once, also where two cells of the grid share a bucket", () => {
    // The cells (11, 38) and (12, 39) share one: both are looked at for somebody in either.
    const { walk: path } = graphOf([], { xz: [100, 380, 200, 380], e: [0, 1, 0] });
    const [a, b] = [1.2, 1.7].map((t, id) => ({
      ...person(0, t, true, { speed: 0, side: 0.5 }),
      id,
    })) as [Pedestrian, Pedestrian];
    stepPedestrians(path, [a, b], DT, world());
    const [pa, pb] = [pedestrianPose(path, a), pedestrianPose(path, b)];
    // 0.5 m apart, so each gives way by half of what is missing to 0.7 m.
    const numbers = [pa.x, pa.z, pb.x, pb.z];
    [11.1, 38.5, 11.8, 38.5].forEach((want, i) => expect(numbers[i]).toBeCloseTo(want, 9));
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
