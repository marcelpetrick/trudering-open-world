// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: where a 10 m bus can drive: its axles follow the lane, and its ends swing out in a bend.
import { describe, expect, it } from "vitest";
import type { RoadGraph } from "../../../src/npc/graph";
import { longPose, longWays, placeOn, type SurfaceAt } from "../../../src/npc/longWays";
import { graphOf, lane, straight } from "./fixtures";

const BODY = { halfLength: 5, halfWidth: 1.25, front: 2.7, rear: -2.5 };
/** A quarter circle to the right with radius `r` from (0, 0) northwards to (r, -r). */
const bend = (r: number) =>
  Array.from({ length: 13 }, (_, k): [number, number] => {
    const turn = (k / 12) * (Math.PI / 2);
    return [r - r * Math.cos(turn), -r * Math.sin(turn)];
  });

/** A street to the north, a bend to the right and a street to the east, which leads back. */
function corner(r: number, more: ReturnType<typeof lane>[] = []): RoadGraph {
  return graphOf([
    lane(
      [
        [0, 60],
        [0, 0],
      ],
      30,
      [1],
      { to: 0 },
    ),
    lane(bend(r), 20, [2], { j: 0 }),
    lane(
      [
        [r, -r],
        [r + 60, -r],
      ],
      30,
      [0],
      { to: 1 },
    ),
    ...more,
  ]);
}
const all = (graph: RoadGraph) => graph.lanes.map((_, index) => index);
const used = (graph: RoadGraph, surfaceAt?: SurfaceAt) =>
  [...longWays(graph, BODY, surfaceAt)].sort((a, b) => a - b);
/** Asphalt up to so far (m) to the left of the way round the corner, and everywhere on its right. */
const paved =
  (r: number, room: number): SurfaceAt =>
  (x, z) => {
    const away = z > 0 ? -x : x > r ? -r - z : Math.hypot(x - r, z) - r;
    return away <= room ? "carriageway" : "sidewalk";
  };

describe("REQ-103 the place of a long vehicle", () => {
  it("is on the lanes one after the other, and at their ends beyond them", () => {
    const { lanes } = corner(10);
    expect(placeOn(lanes, 30)).toMatchObject({ x: 0, z: 30 });
    expect(placeOn(lanes, -5)).toMatchObject({ x: 0, z: 60 });
    const [first, link] = lanes;
    const far = (first?.length ?? 0) + (link?.length ?? 0) + 20;
    expect(placeOn(lanes, far).x).toBeCloseTo(30, 6);
    expect(placeOn(lanes, 1000).x).toBeCloseTo(70, 6);
  });

  it("has both axles on the lane, so it lies across the inside of a bend", () => {
    const { lanes } = corner(10);
    const straightOn = longPose(lanes, 30, BODY);
    expect(straightOn.x).toBeCloseTo(0, 9);
    expect(straightOn).toMatchObject({ z: 30, heading: Math.PI });
    const at = 60 + (lanes[1]?.length ?? 0) / 2;
    const pose = longPose(lanes, at, BODY);
    // The middle of the bend is 10 m from its centre at (10, 0), the bus a little less.
    expect(Math.hypot(pose.x - 10, pose.z)).toBeCloseTo(9.67, 1);
    for (const by of [BODY.front, BODY.rear]) {
      const [x, z] = [pose.x + by * Math.sin(pose.heading), pose.z + by * Math.cos(pose.heading)];
      expect(Math.hypot(x - 10, z)).toBeCloseTo(10, 1);
    }
  });
});

describe("REQ-103 the ways of a long vehicle", () => {
  it("are all lanes of a street without bends, but none that ends", () => {
    const round = graphOf([
      lane(
        [
          [0, 0],
          [0, -100],
        ],
        50,
        [0],
        { to: 0 },
      ),
    ]);
    expect(used(round)).toEqual([0]);
    expect(used(straight(400))).toEqual([]);
  });

  it("lead through a bend where the ends stay within 1.25 m of the asphalt", () => {
    const graph = corner(8);
    // In this bend the front swings out 2.18 m from the middle of the lane.
    expect(used(graph, paved(8, 1))).toEqual(all(graph));
    expect(used(graph, paved(8, 0.85))).toEqual([]);
    expect(used(graph)).toEqual(all(graph));
  });

  it("do not mind the asphalt where the lane itself has none, at the edge of the map", () => {
    const graph = corner(8);
    expect(used(graph, () => "other")).toEqual(all(graph));
  });

  /** A street from the east ends at the corner. Its lane lies so far (m) left of the way out. */
  const withOthers = (aside: number, end: number) =>
    corner(8, [
      lane(
        [
          [70, -8 - aside],
          [end, -8 - aside],
        ],
        30,
        [4],
        { to: 0 },
      ),
      lane(
        [
          [end, -8 - aside],
          [-3.5, 0],
        ],
        20,
        [5],
        { j: 0 },
      ),
      lane(
        [
          [-3.5, 0],
          [-3.5, 60],
        ],
        30,
        [3],
        { to: 1 },
      ),
    ]);

  it("keep off the lane where others wait at the junction", () => {
    // The front swings out to 2.18 m, and the others need 0.95 m on each side of their middle.
    expect(used(withOthers(2.8, 5))).not.toContain(1);
    expect(used(withOthers(3.4, 5))).toContain(1);
    // Nobody waits in the last 1.5 m before the line, nor behind it.
    expect(used(withOthers(2.8, 14))).toContain(1);
  });

  it("keep off the lane on which others come out of the junction", () => {
    // The rear swings out to the left at the start of the bend, on the lane towards the south.
    const beside = (aside: number) =>
      corner(8, [
        lane(
          [
            [70, -12],
            [30, -12],
          ],
          30,
          [4],
          { to: 0 },
        ),
        lane(
          [
            [30, -12],
            [-aside, -6],
          ],
          20,
          [5],
          { j: 0 },
        ),
        lane(
          [
            [-aside, -6],
            [-aside, 60],
          ],
          30,
          [3],
          { to: 1 },
        ),
      ]);
    expect(used(beside(2.4))).not.toContain(1);
    expect(used(beside(3.4))).toContain(1);
  });
});
