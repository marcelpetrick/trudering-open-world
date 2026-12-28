// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from "vitest";
import { lanePose, nearestOnLane, parseRoadGraph, type Lane } from "../../../src/npc/graph";
import { createRng } from "../../../src/rng";
import { graphOf, junction, lane, walkGraph } from "./fixtures";

/** The nearest point of a lane, with every part of it measured. */
function measuredOn({ xs, zs, along }: Lane, x: number, z: number) {
  let [best, nearest] = [{ s: 0, offset: 0 }, Infinity];
  for (let k = 0; k < xs.length - 1; k++) {
    const [ax, az] = [xs[k] as number, zs[k] as number];
    const [dx, dz] = [(xs[k + 1] as number) - ax, (zs[k + 1] as number) - az];
    const span = Math.hypot(dx, dz);
    const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (span * span), 0), 1);
    const [px, pz] = [ax + dx * t, az + dz * t];
    const distance = Math.hypot(x - px, z - pz);
    if (distance >= nearest) continue;
    nearest = distance;
    best = {
      s: (along[k] as number) + t * span,
      offset: ((x - px) * -dz + (z - pz) * dx) / span,
    };
  }
  return best;
}

const valid = () => ({
  format: 1,
  unit: 0.1,
  nodes: { id: [5], xz: [0, 0] },
  lanes: [{ p: [0, 0, 100, 0], v: 36, next: [], to: 0 }],
  walk: { xz: [0, 0, 100, 0], e: [0, 1, 1] },
});

describe("road graph", () => {
  it("reads lanes in metres and m/s and links each turn to its approach lane", () => {
    const graph = junction();
    const [west, , turn] = graph.lanes;
    expect(west?.length).toBe(95);
    expect(west?.speed).toBeCloseTo(50 / 3.6, 12);
    expect([west?.junction, west?.node, west?.yieldTo, west?.from]).toEqual([false, 0, [1], -1]);
    expect([turn?.junction, turn?.node, turn?.from, turn?.next]).toEqual([true, 0, 0, [4]]);
    expect(graph.nodeIds).toEqual([100, 200, 300]);
  });

  it("drops repeated points and keeps a lane of one point usable", () => {
    const graph = graphOf([
      lane(
        [
          [0, 0],
          [0, 0],
          [3, 4],
          [3, 4],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]);
    expect(Array.from(graph.lanes[0]?.along ?? [])).toEqual([0, 5]);
    const dot = graphOf([
      lane(
        [
          [2, 2],
          [2, 2],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]).lanes[0];
    if (!dot) throw new Error("missing lane");
    expect(dot.length).toBe(0);
    expect(lanePose(dot, 1)).toEqual({ x: 2, z: 2, heading: 0 });
    expect(nearestOnLane(dot, 2, 3)).toEqual({ s: 0, offset: 0 });
  });

  it("gives the pose along a lane with the car heading convention", () => {
    const bent = graphOf([
      lane(
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]).lanes[0];
    if (!bent) throw new Error("missing lane");
    // Heading 0 faces +z; eastwards (+x) is +pi/2.
    expect(lanePose(bent, 4)).toEqual({ x: 4, z: 0, heading: Math.PI / 2 });
    expect(lanePose(bent, 15)).toEqual({ x: 10, z: 5, heading: 0 });
    expect(lanePose(bent, -3)).toEqual({ x: 0, z: 0, heading: Math.PI / 2 });
    expect(lanePose(bent, 99)).toEqual({ x: 10, z: 10, heading: 0 });
  });

  it("projects a point onto a lane with its signed side offset", () => {
    const east = graphOf([
      lane(
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]).lanes[0];
    if (!east) throw new Error("missing lane");
    // Right of an eastbound lane is +z (south).
    expect(nearestOnLane(east, 4, 2)).toEqual({ s: 4, offset: 2 });
    expect(nearestOnLane(east, 4, -1)).toEqual({ s: 4, offset: -1 });
    expect(nearestOnLane(east, 13, 6)).toEqual({ s: 16, offset: -3 });
  });

  it("finds the same nearest point as when each part of the lane is measured (REQ-073)", () => {
    const rng = createRng(11);
    for (let k = 0; k < 300; k++) {
      const points: [number, number][] = [[rng.range(-900, 900), rng.range(-900, 900)]];
      for (let i = rng.int(8); i >= 0; i--) {
        const [x, z] = points.at(-1) as [number, number];
        points.push([x + rng.range(-20, 20), z + rng.range(-20, 20)]);
      }
      const one = graphOf([lane(points, 30, [], { to: 0 })]).lanes[0] as Lane;
      const corner = rng.int(one.xs.length);
      // Beside a corner two parts are equally near: the first one counts, to the last digit.
      const near = [one.xs[corner] as number, one.zs[corner] as number] as const;
      for (const [x, z] of [
        near,
        [near[0] + rng.range(-3, 3), near[1] + rng.range(-3, 3)] as const,
        [near[0] + rng.range(-60, 60), near[1] + rng.range(-60, 60)] as const,
      ]) {
        expect(nearestOnLane(one, x, z)).toEqual(measuredOn(one, x, z));
      }
    }
  });

  it("takes no exact measure of the parts of a lane that are clearly farther away (REQ-073)", () => {
    const points = Array.from({ length: 21 }, (_, i): [number, number] => [10 * i, 0]);
    const long = graphOf([lane(points, 30, [], { to: 0 })]).lanes[0] as Lane;
    const hypot = vi.spyOn(Math, "hypot");
    const hit = nearestOnLane(long, 14, 3);
    const asked = hypot.mock.calls.length;
    hypot.mockRestore();
    expect(hit).toEqual({ s: 14, offset: 3 });
    // The first part and the nearest one, each with its length and its distance.
    expect(asked).toBe(4);
  });

  it("reads the walking graph with its crossings and links per vertex", () => {
    const { walk } = walkGraph();
    expect(walk.edges[4]).toEqual({ a: 1, b: 4, crossing: true, length: 10 });
    expect(walk.links[1]).toEqual([0, 1, 4]);
    expect(Array.from(walk.xs)).toEqual([0, 40, 40, 0, 40, 80]);
  });

  it.each([
    ["format", { format: 2 }],
    ["unit", { unit: 0 }],
    ["nodes", { nodes: { id: [5], xz: [0] } }],
    ["lanes", { lanes: {} }],
    ["lane 0", { lanes: [{ p: [0, 0, 1], v: 36, next: [], to: 0 }] }],
    ["lane 0", { lanes: [{ p: [0, 0, 1, 1], v: 0, next: [], to: 0 }] }],
    ["lane 0", { lanes: [{ p: [0, 0, 1, 1], v: 36, next: [3], to: 0 }] }],
    ["lane 0", { lanes: [{ p: [0, 0, 1, 1], v: 36, next: [], to: 4 }] }],
    ["lane 0", { lanes: [{ p: [0, 0, 1, 1], v: 36, next: [], j: 0, to: 0 }] }],
    ["lane 0", { lanes: [{ p: [0, 0, 1, 1], v: 36, next: [], to: 0, y: [1] }] }],
    ["lane 0", { lanes: [null] }],
    ["walk", { walk: { xz: [0, 0], e: [0, 1, 0] } }],
    ["walk", { walk: { xz: [0, 0, 1, 1], e: [0, 1, 2] } }],
    ["walk", { walk: { xz: [0, 0, 1], e: [] } }],
    ["walk", { walk: { xz: [0, 0, 1, 1], e: [0, 1] } }],
    ["walk", { walk: { xz: [0, 0, 1, 1], e: [0, 1, 0.5] } }],
    ["walk", { walk: null }],
  ])("rejects a bad %s", (part, change) => {
    expect(() => parseRoadGraph({ ...valid(), ...change })).toThrow(`Road graph: bad ${part}`);
  });

  it("rejects a circle of lanes without length, on which a car would drive for ever (REQ-080)", () => {
    const dot = (...next: number[]) => ({ p: [3, 3, 3, 3], v: 36, next, to: 0 });
    const long = (...next: number[]) => ({ p: [3, 3, 9, 3], v: 36, next, to: 0 });
    const read = (...lanes: unknown[]) => parseRoadGraph({ ...valid(), lanes }).lanes.length;
    expect(() => read(dot(0))).toThrow("Road graph: bad lane 0");
    expect(() => read(long(1), dot(2, 0), dot(1))).toThrow("Road graph: bad lane 1");
    // Lanes without length that lead on, that join, or that end are fine.
    expect(read(dot(1), long(0))).toBe(2);
    expect(read(dot(1, 2), dot(3), dot(3), dot())).toBe(4);
  });

  it("rejects a document that is not an object", () => {
    expect(() => parseRoadGraph(null)).toThrow("Road graph: bad format");
    expect(parseRoadGraph(valid()).lanes).toHaveLength(1);
  });
});
