// SPDX-License-Identifier: GPL-3.0-or-later
// Owner 2026-12-15: dent the car at the impact point; dents add up, to a cap.
import { describe, expect, test } from "vitest";
import {
  DENT_CAP,
  DENT_DEPTH,
  DENT_RADIUS,
  dentPositions,
  dentReaches,
} from "../../../src/car/dents";

/** One triangle in the x-y plane at z = 0 plus one far triangle, non-indexed. */
function mesh() {
  const positions = new Float32Array([0, 0, 0, 0.2, 0, 0, 0, 0.2, 0, 5, 5, 5, 6, 5, 5, 5, 6, 5]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0]);
  return { positions, normals, original: positions.slice() };
}

describe("dents", () => {
  test("push vertices along the direction, full depth at the centre and none at the radius", () => {
    expect([DENT_RADIUS, DENT_DEPTH, DENT_CAP]).toEqual([1.5, 0.06, 0.6]);
    const { positions, normals, original } = mesh();
    const moved = dentPositions(positions, normals, original, [0, 0, 0], [0, 0, -1], DENT_DEPTH);
    expect(moved).toBe(3);
    // Vertex 0 at the centre: the full depth. Vertices 1 and 2 at 0.2 m: 1 - 0.2/1.5.
    const falloff = 1 - 0.2 / DENT_RADIUS;
    expect(positions[2]).toBeCloseTo(-DENT_DEPTH, 6);
    expect(positions[5]).toBeCloseTo(-DENT_DEPTH * falloff, 6);
    expect(positions[8]).toBeCloseTo(-DENT_DEPTH * falloff, 6);
    // The far triangle keeps its place and its normals.
    expect([...positions.slice(9)]).toEqual([...original.slice(9)]);
    expect([...normals.slice(9)]).toEqual([1, 0, 0, 1, 0, 0, 1, 0, 0]);
  });

  test("gives a dented triangle its new face normal", () => {
    const { positions, normals, original } = mesh();
    dentPositions(positions, normals, original, [0.2, 0, 0], [0, 0, -1], DENT_DEPTH);
    // Vertex 1 sank most: the face now leans towards +x.
    const [nx = 0, ny = 0, nz = 0] = normals;
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 6);
    expect(nx).toBeCloseTo(0.03996255, 7);
    expect(nz).toBeGreaterThan(0.9);
    expect([...normals.slice(0, 3)]).toEqual([...normals.slice(3, 6)]);
  });

  test("gives a folded triangle with coincident vertices zero normals", () => {
    const original = new Float32Array([0, 0, 0, 0, 0, 0, 1, 0, 0]);
    const positions = original.slice();
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect(dentPositions(positions, normals, original, [0, 0, 0], [0, 0, -1], 0.375)).toBe(3);
    expect([...positions]).toEqual([0, 0, -0.375, 0, 0, -0.375, 1, 0, -0.125]);
    expect([...normals]).toEqual(Array<number>(9).fill(0));
  });

  test("add up over crashes but never move a vertex more than the cap", () => {
    const { positions, normals, original } = mesh();
    dentPositions(positions, normals, original, [0, 0, 0], [0, 0, -1], DENT_DEPTH);
    dentPositions(positions, normals, original, [0, 0, 0], [0, 0, -1], DENT_DEPTH);
    expect(positions[2]).toBeCloseTo(-2 * DENT_DEPTH, 6);
    for (let crash = 0; crash < 10; crash++) {
      dentPositions(positions, normals, original, [0, 0, 0], [0, 0, -1], DENT_DEPTH);
    }
    expect(positions[2]).toBeCloseTo(-DENT_CAP, 6);
    // Sideways dents are capped by the total distance from the original place, too.
    dentPositions(positions, normals, original, [0, 0, 0], [1, 0, 0], DENT_DEPTH);
    const offset = Math.hypot(positions[0] ?? 0, positions[1] ?? 0, positions[2] ?? 0);
    expect(offset).toBeCloseTo(DENT_CAP, 6);
  });

  test("a dent away from every vertex changes nothing", () => {
    const { positions, normals, original } = mesh();
    const before = positions.slice();
    expect(dentPositions(positions, normals, original, [2, 2, 2], [0, 0, -1], DENT_DEPTH)).toBe(0);
    expect(positions).toEqual(before);
  });
});

test("tells without a change whether a dent reaches a vertex (REQ-073)", () => {
  const places = new Float32Array([5, 5, 5, 0, 0, 0]);
  expect(dentReaches(places, [0, DENT_RADIUS - 0.01, 0])).toBe(true);
  expect(dentReaches(places, [0, DENT_RADIUS, 0])).toBe(false);
  // The same limit as the dent itself.
  const move = (y: number) =>
    dentPositions(places.slice(), new Float32Array(6), places, [0, y, 0], [0, -1, 0], 0.1);
  expect([move(DENT_RADIUS - 0.01), move(DENT_RADIUS)]).toEqual([1, 0]);
  // Missing coordinates count as zero, as in the dent.
  expect(dentReaches(new Float32Array([1]), [1, 0, 0])).toBe(true);
});

test("uses zero for missing trailing rest coordinates", () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 0]);
  const normals = new Float32Array(9);
  const original = new Float32Array([0, 0, 0, 1, 0, 0, 0]);
  expect(dentPositions(positions, normals, original, [0, 0, 0], [0, 1, 0], 0.25)).toBe(3);
  expect([...positions]).toEqual([0, 0.25, 0, 1, Math.fround(1 / 12), 0, 0, 0.25, 0]);
  expect([...normals]).toEqual([-0, 0, 0, -0, 0, 0, -0, 0, 0]);
});

test("dents a single stored vertex and gives the incomplete face zero normals", () => {
  const positions = new Float32Array(3);
  const normals = new Float32Array(9).fill(1);
  expect(dentPositions(positions, normals, positions.slice(), [0, 0, 0], [0, 1, 0], 0.25)).toBe(1);
  expect([...positions]).toEqual([0, 0.25, 0]);
  expect([...normals]).toEqual(Array<number>(9).fill(0));
});

test.each([0, 1, 2])("rejects a vertex destination with only %i components", (length) => {
  const positions = new Float32Array(length).fill(0.125);
  const normals = new Float32Array(9).fill(1);
  expect(() =>
    dentPositions(positions, normals, new Float32Array(3), [0, 0, 0], [0, 1, 0], 0.25),
  ).toThrow(RangeError);
  expect([...positions]).toEqual(Array<number>(length).fill(0.125));
  expect([...normals]).toEqual(Array<number>(9).fill(1));
});
