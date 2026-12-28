// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: what a step of the people asks for only once, or only for those who are near.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createPedestrian,
  pedestrianPose,
  stepPedestrians,
  wayHeading,
  type Pedestrian,
} from "../../../src/npc/pedestrians";
import { wayOf, waysOf } from "../../../src/npc/walkWays";
import { createRng } from "../../../src/rng";
import { graphOf, walkGraph } from "./fixtures";

const DT = 1 / 30;
const world = {
  random: () => 0.9,
  insideFootprint: () => false,
  cars: [],
  pushers: [],
  boxes: [],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the ways of the walking paths (REQ-073)", () => {
  it("hold the start, the direction and the heading of each path, both ways", () => {
    const { walk } = walkGraph();
    const ways = waysOf(walk);
    const read = (edge: number, forward: boolean) => {
      const at = wayOf(walk, edge, forward);
      return Array.from(ways.subarray(at, at + 5));
    };
    // Path 0 runs east from (0, 0) to (40, 0), and path 4 north from (40, 0) to (40, -10).
    expect(read(0, true)).toEqual([0, 0, 1, 0, Math.PI / 2]);
    expect(read(0, false)).toEqual([40, 0, -1, 0, -Math.PI / 2]);
    expect(read(4, true)).toEqual([40, 0, 0, -1, Math.PI]);
    expect(read(4, false)).toEqual([40, -10, 0, 1, 0]);
  });

  it("have no direction on a path without length, and none for a path that is not there", () => {
    const { walk } = graphOf([], { xz: [30, 50, 30, 50], e: [0, 1, 0] });
    const ways = waysOf(walk);
    for (const edge of [0, 1, -1, 7]) {
      const at = wayOf(walk, edge, true);
      expect(Array.from(ways.subarray(at, at + 5))).toEqual([3, 5, 0, 0, 0]);
    }
  });

  it("are worked out once for each graph", () => {
    const [one, other] = [walkGraph().walk, walkGraph().walk];
    const ways = waysOf(one);
    expect(waysOf(other)).not.toBe(ways);
    expect(waysOf(one)).toBe(ways);
  });

  it("give the same places as the formula of the path, to the last digit", () => {
    const rng = createRng(5);
    const xz = Array.from({ length: 80 }, () => rng.int(9000) - 4500);
    const e = Array.from({ length: 60 }, () => [rng.int(40), rng.int(40), 0]).flat();
    const { walk } = graphOf([], { xz, e });
    for (let edge = 0; edge < 60; edge++) {
      for (const forward of [true, false]) {
        const person = createPedestrian(1, edge, rng.range(0, 50), forward, 1.4, 0.4, 7);
        const { a, b } = walk.edges[edge] as (typeof walk.edges)[number];
        const [from, to] = forward ? [a, b] : [b, a];
        const [ax, az] = [walk.xs[from] as number, walk.zs[from] as number];
        const [wx, wz] = [(walk.xs[to] as number) - ax, (walk.zs[to] as number) - az];
        const length = Math.sqrt(wx * wx + wz * wz) || 1;
        const [dx, dz] = [wx / length, wz / length];
        expect(pedestrianPose(walk, person)).toEqual({
          x: ax + dx * person.t - dz * person.side,
          z: az + dz * person.t + dx * person.side,
          heading: 0,
        });
        expect(wayHeading(walk, person)).toBe(Math.atan2(wx, wz));
      }
    }
  });
});

describe("the work of a step of the people (REQ-073)", () => {
  it("measures the distance only to those who are near", () => {
    const { walk } = walkGraph();
    // In one row, 0.75 m apart: everybody has others in the cells around, but nobody is too near.
    const people: Pedestrian[] = Array.from({ length: 40 }, (_, i) =>
      createPedestrian(i, 0, 1 + 0.75 * i, true, 1.4, 0.4, 7),
    );
    stepPedestrians(walk, people, DT, world);
    const hypot = vi.spyOn(Math, "hypot");
    stepPedestrians(walk, people, DT, world);
    // Once for each of them: how strong the pushes are.
    expect(hypot).toHaveBeenCalledTimes(40);
  });
});
