// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: street distances and routes over the lane graph.
import { describe, expect, it } from "vitest";
import { createStreets } from "../../../src/missions/streets";
import { graphOf, lane } from "../npc/fixtures";
import { longStreet } from "./fixtures";

type Point = readonly [number, number];
const streets = (...lanes: [points: Point[], next: number[]][]) =>
  createStreets(graphOf(lanes.map(([points, next]) => lane(points, 30, next, { to: 0 }))).lanes);

/** Rounds to a micrometre: long lanes carry tiny floating-point errors. */
const round = (value: number) => Math.round(value * 1e6) / 1e6 + 0;
const flat = (points: readonly { x: number; z: number }[]) =>
  points.map(({ x, z }) => [round(x), round(z)]);

describe("a route on one street", () => {
  it("joins the lane, follows it and leaves it at the target", () => {
    const way = longStreet().toward({ x: 100, z: 4.5 }).from(0, 3.5);
    expect(way && flat(way.points)).toEqual([
      [0, 3.5],
      [0, 1.5],
      [100, 1.5],
      [100, 4.5],
    ]);
    // 2 m to the lane, 100 m along it and 3 m to the target.
    expect(way?.metres).toBeCloseTo(105, 9);
  });

  it("takes the lane of the own direction, not only the nearest one", () => {
    const west = longStreet().toward({ x: -100, z: 3 }).from(0, 3);
    expect(west && flat(west.points)).toEqual([
      [0, 3],
      [0, -1.5],
      [-100, -1.5],
      [-100, 3],
    ]);
    expect(west?.metres).toBeCloseTo(109, 9);
  });

  it("follows the bends and measures along them", () => {
    const bend = streets([
      [
        [0, 0],
        [30, 0],
        [30, 40],
      ],
      [],
    ]);
    const way = bend.toward({ x: 30, z: 40 }).from(0, 0);
    expect(way && flat(way.points)).toEqual([
      [0, 0],
      [30, 0],
      [30, 40],
    ]);
    expect(way?.metres).toBeCloseTo(70, 9);
  });

  it("is a single point at the target itself", () => {
    const way = longStreet().toward({ x: 5, z: 1.5 }).from(5, 1.5);
    expect(way && flat(way.points)).toEqual([[5, 1.5]]);
    expect(way?.metres).toBe(0);
  });
});

describe("the time at the speed limits", () => {
  /** 100 m at 36 km/h, then 100 m at 18 km/h to the south. */
  const town = createStreets(
    graphOf([
      lane(
        [
          [0, 0],
          [100, 0],
        ],
        36,
        [1],
        { to: 0 },
      ),
      lane(
        [
          [100, 0],
          [100, 100],
        ],
        18,
        [],
        { to: 0 },
      ),
    ]).lanes,
  );

  it("adds up the limits of the lanes on the way", () => {
    expect(town.toward({ x: 100, z: 100 }).from(0, 0)?.seconds).toBeCloseTo(10 + 20, 9);
    expect(town.toward({ x: 50, z: 0 }).from(0, 0)?.seconds).toBeCloseTo(5, 9);
    // The limits hold against the direction of a lane too.
    expect(town.toward({ x: 0, z: 0 }).from(100, 100)?.seconds).toBeCloseTo(30, 9);
  });

  it("takes the limit of the first and the last lane for the ways beside the street", () => {
    // 5 m to the first lane at 10 m/s, and 5 m from the last lane at 5 m/s.
    const way = town.toward({ x: 105, z: 100 }).from(0, -5);
    expect(way?.metres).toBeCloseTo(210, 9);
    expect(way?.seconds).toBeCloseTo(0.5 + 30 + 1, 9);
  });

  it("is 0 at the target itself", () => {
    expect(town.toward({ x: 5, z: 0 }).from(5, 0)?.seconds).toBe(0);
  });
});

describe("a route over several lanes", () => {
  it("takes the shorter way", () => {
    // Two ways from (0, 0) to (100, 0): straight on 100 m, or a bow of 300 m.
    const town = streets(
      [
        [
          [-50, 0],
          [0, 0],
        ],
        [1, 2],
      ],
      [
        [
          [0, 0],
          [100, 0],
        ],
        [3],
      ],
      [
        [
          [0, 0],
          [0, 100],
          [100, 100],
          [100, 0],
        ],
        [3],
      ],
      [
        [
          [100, 0],
          [150, 0],
        ],
        [],
      ],
    );
    const way = town.toward({ x: 150, z: 0 }).from(-50, 0);
    expect(way && flat(way.points)).toEqual([
      [-50, 0],
      [0, 0],
      [100, 0],
      [150, 0],
    ]);
    expect(way?.metres).toBeCloseTo(200, 9);
  });

  it("goes back over the same lanes, against their direction", () => {
    const road = streets(
      [
        [
          [0, 0],
          [60, 0],
        ],
        [1],
      ],
      [
        [
          [60, 0],
          [60, 80],
          [90, 80],
        ],
        [],
      ],
    );
    const back = road.toward({ x: 0, z: 0 }).from(90, 80);
    expect(back && flat(back.points)).toEqual([
      [90, 80],
      [60, 80],
      [60, 0],
      [0, 0],
    ]);
    expect(back?.metres).toBeCloseTo(170, 9);
  });

  it("drives round a block of up to 1.5 times the length instead of against a lane", () => {
    // Lane 1 leads the wrong way over 100 m; lane 2 is a bow with the given depth.
    const block = (depth: number) =>
      streets(
        [
          [
            [-50, 0],
            [0, 0],
          ],
          [2],
        ],
        [
          [
            [100, 0],
            [0, 0],
          ],
          [2],
        ],
        [
          [
            [0, 0],
            [0, depth],
            [100, depth],
            [100, 0],
          ],
          [1, 3],
        ],
        [
          [
            [100, 0],
            [150, 0],
          ],
          [],
        ],
      )
        .toward({ x: 150, z: 0 })
        .from(-50, 0)?.metres;
    expect(block(24)).toBeCloseTo(248, 9);
    expect(block(26)).toBeCloseTo(200, 9);
  });
});

describe("the choice between ways", () => {
  it("reaches a target near the end of a lane from that end", () => {
    // Against both lanes 80 m; the bow in the right direction is 220 m long.
    const town = streets(
      [
        [
          [0, 0],
          [100, 0],
        ],
        [1],
      ],
      [
        [
          [100, 0],
          [100, 50],
        ],
        [2],
      ],
      [
        [
          [100, 50],
          [0, 50],
          [0, 0],
        ],
        [0],
      ],
    );
    expect(town.toward({ x: 70, z: 0 }).from(100, 50)?.metres).toBeCloseTo(80, 9);
  });

  it("takes the shorter of two lanes between the same corners", () => {
    const straight: [number, number][] = [
      [0, 0],
      [100, 0],
    ];
    const bow: [number, number][] = [
      [0, 0],
      [50, 40],
      [100, 0],
    ];
    for (const pair of [streets([straight, []], [bow, []]), streets([bow, []], [straight, []])]) {
      expect(pair.toward({ x: 100, z: 0 }).from(0, 0)?.metres).toBeCloseTo(100, 9);
    }
  });

  it("drives on round the loop instead of far back on the same lane", () => {
    const loop = streets(
      [
        [
          [0, 0],
          [0, 100],
          [20, 100],
          [20, 0],
        ],
        [1],
      ],
      [
        [
          [20, 0],
          [0, 0],
        ],
        [0],
      ],
    );
    expect(loop.toward({ x: 0, z: 15 }).from(20, 15)?.metres).toBeCloseTo(50, 9);
  });

  it("takes the lane that is nearer to the target", () => {
    const pair = streets(
      [
        [
          [-50, 6],
          [150, 6],
        ],
        [],
      ],
      [
        [
          [-50, 0],
          [150, 0],
        ],
        [],
      ],
    );
    const way = pair.toward({ x: 100, z: 1 }).from(0, 3);
    expect(way && flat(way.points)).toEqual([
      [0, 3],
      [0, 0],
      [100, 0],
      [100, 1],
    ]);
  });
});

describe("places without a route", () => {
  it("has no route to another network", () => {
    const islands = streets(
      [
        [
          [0, 0],
          [100, 0],
        ],
        [],
      ],
      [
        [
          [0, 500],
          [100, 500],
        ],
        [],
      ],
    );
    expect(islands.toward({ x: 50, z: 500 }).from(50, 0)).toBeUndefined();
    expect(islands.toward({ x: 50, z: 500 }).from(0, 500)?.metres).toBeCloseTo(50, 9);
  });

  it("searches in parts and then knows the same ways (REQ-073)", () => {
    const chain = Array.from({ length: 50 }, (_, k): [Point[], number[]] => [
      [
        [10 * k, 0],
        [10 * k + 10, 0],
      ],
      k < 49 ? [k + 1] : [],
    ]);
    const long = streets(...chain);
    const target = { x: 495, z: 2 };
    const search = long.search(target);
    let parts = 1;
    let field = search.run(10);
    for (; !field; field = search.run(10)) parts++;
    // 51 corners, and one of them is found twice: from both ends of the lane of the target.
    expect(parts).toBeGreaterThanOrEqual(6);
    expect(parts).toBeLessThanOrEqual(7);
    expect(field.from(3, 1)).toEqual(long.toward(target).from(3, 1));
    // Straight to the start of the second lane, and straight from the end of the last but one.
    expect(field.from(3, 1)?.metres).toBeCloseTo(Math.hypot(7, 1) + 480 + Math.hypot(5, 2), 9);
  });

  it("has no route without lanes", () => {
    expect(createStreets([]).toward({ x: 0, z: 0 }).from(1, 1)).toBeUndefined();
  });
});
