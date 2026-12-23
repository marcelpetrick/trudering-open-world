// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-033, A-60: each check of the world audit on a small example with one known defect.
import { BufferGeometry, Float32BufferAttribute, Uint8BufferAttribute } from "three";
import { describe, expect, it } from "vitest";
import {
  along,
  createLaneSearch,
  doorDepth,
  drawnDoors,
  facesStreet,
  groundRange,
  hangingEdges,
  laneGap,
  overlaps,
  ringArea,
  wallFronts,
} from "./worldAudit";

/** A box from (x0, z0) to (x1, z1), round the way of the world data. */
const box = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

describe("REQ-033 the checks for outlines", () => {
  it("measures the area far away from the origin", () => {
    expect(ringArea(box(1000, 2000, 1002, 2003))).toBe(6);
  });

  it("finds the highest and the lowest ground at the corners", () => {
    const slope = (x: number) => 500 + x;
    expect(groundRange(box(-2, 0, 3, 4), 500, slope)).toEqual({ high: 3, low: -2 });
  });

  it("finds outlines that share more than the limit, also one inside another", () => {
    const rings = [box(0, 0, 4, 4), box(3, 3, 6, 6), box(4, 0, 8, 3), box(1, 1, 3, 3)];
    expect(overlaps(rings, 0.5)).toEqual([
      { a: 0, b: 1, area: expect.closeTo(1, 9) as number },
      { a: 0, b: 3, area: expect.closeTo(4, 9) as number },
    ]);
    expect(overlaps(rings, 1.5)).toEqual([{ a: 0, b: 3, area: expect.closeTo(4, 9) as number }]);
  });
});

describe("REQ-033 the checks against lanes", () => {
  const search = createLaneSearch([{ xs: Float64Array.of(0, 10), zs: Float64Array.of(0, 0) }], 5);

  it("finds the nearest point of a lane within reach", () => {
    expect(search(4, 3)).toEqual({ x: 4, z: 0, distance: 3 });
    expect(search(13, 4)).toEqual({ x: 10, z: 0, distance: 5 });
    expect(search(4, 5.1)).toBeUndefined();
  });

  it("walks a line in steps no longer than asked", () => {
    expect(along({ x: 0, z: 0 }, { x: 3, z: 0 }, 2)).toEqual([
      { x: 0, z: 0 },
      { x: 1.5, z: 0 },
    ]);
  });

  it("measures the gap of an outline between its corners too", () => {
    expect(laneGap(box(2, 1, 8, 4), search)).toBe(1);
    expect(laneGap(box(2, -1, 8, 4), search)).toBe(0);
    expect(laneGap(box(2, 6, 8, 9), search)).toBe(Infinity);
  });

  it("gives the walls from 2 m with the way they look, away from the house", () => {
    expect(wallFronts(box(0, 0, 4, 1))).toEqual([
      { x: 2, z: 0, nx: 0, nz: -1 },
      { x: 2, z: 1, nx: 0, nz: 1 },
    ]);
  });

  it("knows a wall that looks at the street, unless a house stands between", () => {
    const front = { x: 5, z: 4, nx: 0, nz: -1 };
    const free = () => false;
    expect(facesStreet(front, search, free)).toBe(true);
    expect(facesStreet({ ...front, nz: 1 }, search, free)).toBe(false);
    expect(facesStreet({ ...front, z: 6 }, search, free)).toBe(false);
    expect(facesStreet(front, search, (_, z) => z > 1 && z < 2)).toBe(false);
  });
});

describe("REQ-033 the checks for what is drawn", () => {
  /** A wall 6 m long and 3 m high that looks towards +z, as one flat pair of triangles. */
  function wall(opening: [number, number, number, number]) {
    const corners = [
      [0, 0],
      [6, 0],
      [6, 3],
      [0, 0],
      [6, 3],
      [0, 3],
    ] as const;
    const geometry = new BufferGeometry();
    const set = (name: string, size: number, values: readonly number[]) =>
      geometry.setAttribute(name, new Float32BufferAttribute(values, size));
    set(
      "position",
      3,
      corners.flatMap(([u, v]) => [10 + u, 500 + v, 20]),
    );
    set(
      "normal",
      3,
      corners.flatMap(() => [0, 0, 1]),
    );
    set(
      "lookFacadeLayout",
      4,
      corners.flatMap(([u, v]) => [u, v, 2, 1]),
    );
    set(
      "lookDoor",
      4,
      corners.flatMap(() => opening),
    );
    set(
      "_building",
      1,
      corners.map(() => 7),
    );
    return geometry;
  }

  it("finds a door where the shader draws it", () => {
    const door = { building: 7, x: 12, z: 20, nx: 0, nz: 1 };
    expect(drawnDoors(wall([2, 1, 2, 0.5]))).toEqual([
      { ...door, garage: false, bottom: expect.closeTo(500.9, 4) as number, width: 1 },
    ]);
    expect(drawnDoors(wall([2, 2.5, -2, 0]))).toEqual([
      { ...door, garage: true, bottom: expect.closeTo(500.04, 4) as number, width: 2.5 },
    ]);
    expect(drawnDoors(wall([0, 0, 0, 0]))).toEqual([]);
  });

  it("measures a door against the ground at its middle and at its deeper edge", () => {
    const door = { building: 7, garage: true, x: 12, z: 20, nx: 0, nz: 1, bottom: 500, width: 2 };
    const depth = (ground: (x: number, z: number) => number) => doorDepth(door, ground);
    const near = (value: number) => expect.closeTo(value, 9) as number;
    // The ground counts half a metre in front of the door, and rises or falls along it.
    expect(depth((_, z) => 480 + z)).toEqual({ middle: near(0.5), edge: near(0.5) });
    expect(depth((x) => 500 + (x - 12) / 2)).toEqual({ middle: near(0), edge: near(0.5) });
    expect(depth((x) => 499 - (x - 12) / 2)).toEqual({ middle: near(-1), edge: near(-0.5) });
  });

  it("finds a lower edge that hangs above the ground", () => {
    // The ground falls from 500 m at x 10 to 499.4 m at x 16; the edge lies at 500 m.
    const falling = (x: number) => 500 - (x - 10) / 10;
    const found = [{ x: 10, z: 20, gap: expect.closeTo(0.5, 4) as number }];
    expect(hangingEdges(wall([0, 0, 0, 0]), falling)).toEqual(found);
    expect(hangingEdges(wall([0, 0, 0, 0]), () => 500)).toEqual([]);
    const indexed = wall([0, 0, 0, 0]);
    indexed.setIndex(new Uint8BufferAttribute([0, 1, 2, 3, 4, 5], 1));
    expect(hangingEdges(indexed, falling)).toEqual(found);
  });

  it("finds the side of a step that is only a triangle, but no diagonal of a whole side", () => {
    // The side of a step 0.4 m high, 0.43 m deep: the wall is at z 20, the ground at 500 m.
    const side = (...corners: [number, number][]) =>
      new BufferGeometry().setAttribute(
        "position",
        new Float32BufferAttribute(
          corners.flatMap(([z, y]) => [10, 500 + y, 20 + z]),
          3,
        ),
      );
    const triangle: [number, number][] = [
      [0, 0.4],
      [0.43, 0],
      [0.43, 0.4],
    ];
    const ground = () => 500;
    expect(hangingEdges(side(...triangle), ground)).toEqual([
      { x: 10, z: 20, gap: expect.closeTo(0.4, 4) as number },
    ]);
    expect(hangingEdges(side(...triangle, [0, 0.4], [0, 0], [0.43, 0]), ground)).toEqual([]);
  });
});
