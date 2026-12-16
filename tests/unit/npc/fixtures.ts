// SPDX-License-Identifier: GPL-3.0-or-later
import { parseRoadGraph, type LaneRecord, type RoadGraph } from "../../../src/npc/graph";

type Point = readonly [number, number];

/** A lane record from points in metres (stored in decimetres, as the pipeline writes them). */
export function lane(
  points: readonly Point[],
  kmh: number,
  next: number[],
  end: { to: number } | { j: number },
  yieldTo?: number[],
): LaneRecord {
  return {
    p: points.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]),
    v: kmh,
    next,
    ...end,
    ...(yieldTo ? { y: yieldTo } : {}),
  };
}

export function graphOf(
  lanes: LaneRecord[],
  walk: { xz: number[]; e: number[] } = { xz: [], e: [] },
  nodes = { id: [100, 200, 300], xz: [0, 0, 1000, 0, 0, -1000] },
): RoadGraph {
  return parseRoadGraph({ format: 1, unit: 0.1, nodes, lanes, walk });
}

/** One straight lane northwards (towards -z) from z = 0 to z = -length, ending in a dead end. */
export function straight(length = 400, kmh = 50): RoadGraph {
  return graphOf([
    lane(
      [
        [0, 0],
        [0, -length],
      ],
      kmh,
      [],
      { to: 0 },
    ),
  ]);
}

/**
 * A junction at the origin: lane 0 comes from the west and gives way to lane 1 from the
 * south. Lanes 2 and 3 are the turn links across the junction, 4 and 5 leave it.
 */
export function junction(options: { yieldTo?: number[]; westKmh?: number } = {}): RoadGraph {
  return graphOf([
    lane(
      [
        [-100, 0],
        [-5, 0],
      ],
      options.westKmh ?? 50,
      [2],
      { to: 0 },
      options.yieldTo ?? [1],
    ),
    lane(
      [
        [0, 100],
        [0, 5],
      ],
      50,
      [3],
      { to: 0 },
    ),
    lane(
      [
        [-5, 0],
        [5, 0],
      ],
      50,
      [4],
      { j: 0 },
    ),
    lane(
      [
        [0, 5],
        [0, -5],
      ],
      50,
      [5],
      { j: 0 },
    ),
    lane(
      [
        [5, 0],
        [100, 0],
      ],
      50,
      [],
      { to: 1 },
    ),
    lane(
      [
        [0, -5],
        [0, -100],
      ],
      50,
      [],
      { to: 2 },
    ),
  ]);
}

/** Walking paths: a square block of 4 sides of 40 m with a crossing from (40, 0) to (40, -10). */
export function walkGraph(): RoadGraph {
  // Vertices: 0 (0,0), 1 (40,0), 2 (40,40), 3 (0,40), 4 (40,-10), 5 (80,-10).
  const xz = [0, 0, 400, 0, 400, 400, 0, 400, 400, -100, 800, -100];
  const e = [0, 1, 0, 1, 2, 0, 2, 3, 0, 3, 0, 0, 1, 4, 1, 4, 5, 0];
  return graphOf([], { xz, e });
}

/** A grid of two-way streets every 100 m from -600 to 600, with sidewalks beside them. */
export function town(): RoadGraph {
  const lanes: LaneRecord[] = [];
  const xz: number[] = [];
  const e: number[] = [];
  for (let k = -600; k <= 600; k += 100) {
    // Each street is one long lane each way, on the right (as in Germany); the ends link back
    // into the other lane.
    const base = lanes.length;
    lanes.push(
      lane(
        [
          [k - 1.5, -600],
          [k - 1.5, 600],
        ],
        30,
        [base + 1],
        { to: 0 },
      ),
    );
    lanes.push(
      lane(
        [
          [k + 1.5, 600],
          [k + 1.5, -600],
        ],
        30,
        [base],
        { to: 0 },
      ),
    );
    lanes.push(
      lane(
        [
          [-600, k + 1.5],
          [600, k + 1.5],
        ],
        50,
        [base + 3],
        { to: 0 },
      ),
    );
    lanes.push(
      lane(
        [
          [600, k - 1.5],
          [-600, k - 1.5],
        ],
        50,
        [base + 2],
        { to: 0 },
      ),
    );
    const v = xz.length / 2;
    xz.push((k + 5) * 10, -6000, (k + 5) * 10, 6000, -6000, (k + 5) * 10, 6000, (k + 5) * 10);
    e.push(v, v + 1, 0, v + 2, v + 3, k === 0 ? 1 : 0);
  }
  return graphOf(lanes, { xz, e });
}
