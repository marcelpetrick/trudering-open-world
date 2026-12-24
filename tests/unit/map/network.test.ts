// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: the shortest way over the streets, by car with the one-way streets and on foot also
// over the footways. The search runs in slices, so no frame waits for it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as nets from "../../../src/map/network";
import type { Building, Network } from "../../../src/map/network";
import { parseRoadGraph, type LaneRecord } from "../../../src/npc/graph";
import { graphOf, lane } from "../npc/fixtures";
import { longStreetLanes } from "../missions/fixtures";

type Point = readonly [number, number];
const street = (points: Point[], next: number[]): LaneRecord => lane(points, 30, next, { to: 0 });
const NO_WALK = { xz: [], e: [] };

const always = () => true;
function built(building: Building): Network {
  for (;;) {
    const step = building.next();
    if (step.done) return step.value;
  }
}
const carNetwork = (...all: Parameters<typeof nets.carNetwork>) => built(nets.carNetwork(...all));
const footNetwork = (...all: Parameters<typeof nets.footNetwork>) =>
  built(nets.footNetwork(...all));
function route(network: Network, from: Point, to: Point) {
  const search = network.search({ x: to[0], z: to[1] });
  expect(search.run(always)).toBe(true);
  const way = search.from(from[0], from[1]);
  return way && { metres: way.metres, points: way.points.map(({ x, z }) => [round(x), round(z)]) };
}
const round = (value: number) => Math.round(value * 1e6) / 1e6 + 0;

/** A block 100 m wide: lane 0 leads east over the south side, lane 1 back over the north side. */
const oneWayBlock = () =>
  graphOf([
    street(
      [
        [0, 0],
        [100, 0],
      ],
      [1],
    ),
    street(
      [
        [100, 0],
        [100, -80],
        [0, -80],
        [0, 0],
      ],
      [0],
    ),
  ]);

describe("the way of a car", () => {
  it("joins the lane, follows it and leaves it at the goal", () => {
    const way = route(carNetwork(longStreetLanes()), [0, 3.5], [100, 4.5]);
    expect(way?.points).toEqual([
      [0, 3.5],
      [0, 1.5],
      [100, 1.5],
      [100, 4.5],
    ]);
    expect(way?.metres).toBeCloseTo(105, 9);
  });

  it("takes the lane of its direction on a two-way street", () => {
    // The two lanes meet at the east end, where a car can turn.
    const both = graphOf([
      street(
        [
          [-300, 1.5],
          [300, 1.5],
        ],
        [1],
      ),
      street(
        [
          [300, -1.5],
          [-300, -1.5],
        ],
        [],
      ),
    ]);
    const way = route(carNetwork(both.lanes), [0, 3], [-100, 3]);
    expect(way?.points).toEqual([
      [0, 3],
      [0, -1.5],
      [-100, -1.5],
      [-100, 3],
    ]);
  });

  it("goes round the block, however long, instead of against a one-way street", () => {
    const network = carNetwork(oneWayBlock().lanes);
    expect(route(network, [20, 0], [80, 0])?.metres).toBeCloseTo(60, 9);
    const back = route(network, [80, 0], [20, 0]);
    // 20 m to the corner, 260 m round the block and 20 m on.
    expect(back?.metres).toBeCloseTo(300, 9);
    expect(back?.points).toEqual([
      [80, 0],
      [100, 0],
      [100, -80],
      [0, -80],
      [0, 0],
      [20, 0],
    ]);
  });

  it("goes against a lane only when there is no other way", () => {
    const dead = carNetwork(
      graphOf([
        street(
          [
            [0, 0],
            [60, 0],
          ],
          [1],
        ),
        street(
          [
            [60, 0],
            [60, 80],
          ],
          [],
        ),
      ]).lanes,
    );
    const back = route(dead, [60, 80], [0, 0]);
    expect(back?.points).toEqual([
      [60, 80],
      [60, 0],
      [0, 0],
    ]);
    // The length is the true one, without the extra cost of the wrong way.
    expect(back?.metres).toBeCloseTo(140, 9);
  });

  it("follows the turns of a junction and takes the shorter of two ways", () => {
    const fork = carNetwork(
      graphOf([
        street(
          [
            [-50, 0],
            [0, 0],
          ],
          [1, 2],
        ),
        street(
          [
            [0, 0],
            [0, 100],
            [100, 100],
            [100, 0],
          ],
          [3],
        ),
        street(
          [
            [0, 0],
            [100, 0],
          ],
          [3],
        ),
        street(
          [
            [100, 0],
            [150, 0],
          ],
          [],
        ),
      ]).lanes,
    );
    expect(route(fork, [-50, 0], [150, 0])?.metres).toBeCloseTo(200, 9);
  });

  it("is a single point at the goal itself, and nothing without a street", () => {
    expect(route(carNetwork(longStreetLanes()), [5, 1.5], [5, 1.5])).toEqual({
      metres: 0,
      points: [[5, 1.5]],
    });
    expect(route(carNetwork([]), [0, 0], [5, 5])).toBeUndefined();
  });

  it("goes in a straight line to a place that no street joins with the rest", () => {
    const islands = carNetwork(
      graphOf([
        street(
          [
            [0, 0],
            [60, 0],
          ],
          [],
        ),
        street(
          [
            [0, 500],
            [50, 500],
          ],
          [],
        ),
      ]).lanes,
    );
    expect(route(islands, [0, 0], [50, 500])?.points).toEqual([
      [0, 0],
      [50, 0],
      [50, 500],
    ]);
  });
});

describe("the way on foot", () => {
  const foot = (lanes: LaneRecord[], walk: { xz: number[]; e: number[] }) => {
    const graph = graphOf(lanes, walk);
    return footNetwork(graph.lanes, graph.walk);
  };

  it("may go against a one-way street", () => {
    const network = foot(
      [
        street(
          [
            [0, 0],
            [100, 0],
          ],
          [],
        ),
      ],
      NO_WALK,
    );
    expect(route(network, [80, 0], [20, 0])?.metres).toBeCloseTo(60, 9);
  });

  /** A street round three sides of a park, 100 by 200 m, and a footway across, 5 m off the street. */
  const PARK: LaneRecord[] = [
    street(
      [
        [0, 0],
        [0, 200],
        [100, 200],
        [100, 0],
      ],
      [],
    ),
  ];
  const across = (crossing: 0 | 1) => ({
    xz: [-200, 200, 50, 200, 950, 200, 1200, 200],
    e: [0, 1, crossing, 1, 2, 0, 2, 3, crossing],
  });

  it("changes to a footway at a crossing and back to the street", () => {
    const network = foot(PARK, across(1));
    const way = route(network, [0, 0], [100, 0]);
    expect(way?.points).toEqual([
      [0, 0],
      [0, 20],
      [5, 20],
      [95, 20],
      [100, 20],
      [100, 0],
    ]);
    expect(way?.metres).toBeCloseTo(140, 9);
    // The car keeps to the street.
    expect(route(carNetwork(graphOf(PARK).lanes), [0, 0], [100, 0])?.metres).toBeCloseTo(500, 9);
  });

  it("changes at the end of a footway too, but not in the middle of a path or from far away", () => {
    // Without a crossing only the ends join; they lie 20 m beside the street, which is too far.
    expect(route(foot(PARK, across(0)), [0, 0], [100, 0])?.metres).toBeCloseTo(500, 9);
    const near = { xz: [50, 200, 950, 200], e: [0, 1, 0] };
    expect(route(foot(PARK, near), [0, 0], [100, 0])?.metres).toBeCloseTo(140, 9);
  });

  it("starts and ends on a footway", () => {
    const way = route(foot(PARK, across(1)), [50, 22], [60, 19]);
    expect(way?.points).toEqual([
      [50, 22],
      [50, 20],
      [60, 20],
      [60, 19],
    ]);
  });
});

it("ends also where two corners lie on the same spot, whatever the rounding (a path at a lane end)", () => {
  for (let k = 1; k < 60; k++) {
    // The footway ends right beside the end of the lane; that piece of the lane has no length.
    const graph = graphOf(
      [
        street(
          [
            [0, 0],
            [k * 3.7, k * 1.3],
          ],
          [1],
        ),
        street(
          [
            [k * 3.7, k * 1.3],
            [k * 3.7 + 90, k * 1.3 + 7.1],
          ],
          [],
        ),
      ],
      {
        xz: [Math.round(k * 37), Math.round(k * 13), Math.round(k * 37), Math.round(k * 13) + 900],
        e: [0, 1, 0],
      },
    );
    const way = route(
      footNetwork(graph.lanes, graph.walk),
      [k * 3.7, k * 1.3 + 90],
      [k * 3.7 + 90, k * 1.3 + 7.1],
    );
    expect(way?.metres, `k = ${k}`).toBeCloseTo(90 + Math.hypot(90, 7.1), 0);
  }
});

it("finds the street also from far away", () => {
  const way = route(carNetwork(longStreetLanes()), [0, 2500], [100, 1.5]);
  expect(way?.metres).toBeCloseTo(2598.5, 9);
});

it("builds a net in many small steps", () => {
  const lanes = Array.from({ length: 30 }, (_, k) =>
    street(
      [
        [0, 10 * k],
        [100, 10 * k],
      ],
      [],
    ),
  );
  // Each lane takes several steps; the longest part of the net is one of the lanes.
  expect([...nets.carNetwork(graphOf(lanes).lanes)].length).toBeGreaterThan(30 * 3);
});

describe("the search in slices", () => {
  it("stops when the time is up, goes on later, and has no way until it is through", () => {
    // 40 lanes in a row and one check of the time per 8 corners.
    const lanes = Array.from({ length: 40 }, (_, k) =>
      street(
        [
          [10 * k, 0],
          [10 * k + 10, 0],
        ],
        k < 39 ? [k + 1] : [],
      ),
    );
    const search = carNetwork(graphOf(lanes).lanes).search({ x: 400, z: 0 });
    expect(search.from(0, 0)).toBeUndefined();
    let slices = 1;
    while (!search.run(() => false)) {
      slices += 1;
      expect(search.from(0, 0)).toBeUndefined();
    }
    expect(slices).toBeGreaterThan(3);
    expect(search.from(0, 0)?.metres).toBeCloseTo(400, 9);
    expect(search.run(() => false)).toBe(true);
  });
});

describe("the streets of Trudering", () => {
  const { lanes, walk } = parseRoadGraph(
    JSON.parse(
      readFileSync(
        new URL("../../../web/public/world/turnerschule/roadgraph.json", import.meta.url),
        "utf8",
      ),
    ),
  );
  /** Places all over the map, the same in each run: every 97th lane, at its start. */
  const places = lanes.flatMap(({ xs, zs }, index) =>
    index % 97 === 0 ? [{ x: xs[0] as number, z: zs[0] as number }] : [],
  );
  const goals = places.filter((_, index) => index % 6 === 0);
  const routes = (network: Network) =>
    goals.flatMap((goal) => {
      const search = network.search(goal);
      search.run(always);
      return places.map((from) => ({ from, goal, route: search.from(from.x, from.z) }));
    });

  it("has a way between any two places, by car and on foot, never shorter than the straight line", () => {
    expect(places.length).toBeGreaterThan(40);
    for (const network of [carNetwork(lanes), footNetwork(lanes, walk)]) {
      for (const { from, goal, route: way } of routes(network)) {
        const straight = Math.hypot(goal.x - from.x, goal.z - from.z);
        expect(way?.metres).toBeGreaterThan(straight - 0.1);
        expect(way?.points[0]).toEqual(from);
      }
    }
  }, 60_000);

  it("keeps a car in the direction of the lanes, away from both ends of the way", () => {
    const key = (ax: number, az: number, bx: number, bz: number) =>
      [ax, az, bx, bz].map((value) => value.toFixed(2)).join(" ");
    const along = new Set<string>();
    for (const { xs, zs } of lanes) {
      for (let k = 1; k < xs.length; k++) {
        along.add(
          key(...([xs[k - 1], zs[k - 1], xs[k], zs[k]] as [number, number, number, number])),
        );
      }
    }
    let pieces = 0;
    let against = 0;
    for (const { route: way } of routes(carNetwork(lanes))) {
      const inner = way?.points.slice(3, -3) ?? [];
      inner.slice(1).forEach((b, index) => {
        const a = inner[index] as { x: number; z: number };
        pieces += 1;
        if (along.has(key(b.x, b.z, a.x, a.z)) && !along.has(key(a.x, a.z, b.x, b.z))) against += 1;
      });
    }
    expect(pieces).toBeGreaterThan(10_000);
    // Only at the edge of the map, where streets end, is there no other way.
    expect(against / pieces).toBeLessThan(0.001);
  }, 60_000);
});
