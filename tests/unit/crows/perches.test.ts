// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { thingPerches, treePerches } from "../../../src/crows/perches";
import { readPitches } from "../../../src/crows/pitches";
import type { TreeRecord } from "../../../src/trees/instances";

const GOALS = [
  [50, 0, Math.PI, 7.32],
  [-50, 0, 0, 7.32],
  // A small goal beside the pitch, and one far away.
  [0, 40, -Math.PI / 2, 3],
  [500, 0, 0, 5],
] as const;
const pitches = readPitches(GOALS);
const slope = (x: number) => 10 + x / 100;

describe("the places where crows sit (REQ-070)", () => {
  it("are on the bars of the goals and on the lamps of the masts of this ground only", () => {
    const masts = [
      [0, 45, -Math.PI / 2],
      [0, 200, 0],
    ] as const;
    const perches = thingPerches(GOALS, masts, pitches, slope);
    const count = (on: string) => perches.filter((perch) => perch.on === on).length;
    expect(["goal:0", "goal:1", "goal:2", "goal:3"].map(count)).toEqual([4, 4, 2, 0]);
    expect(["floodlight:0", "floodlight:1"].map(count)).toEqual([2, 0]);
    const [onGoal] = perches;
    // The goal at x = 50 faces -x: its bar runs along z, 2.44 m and 0.12 m above the ground.
    expect(onGoal?.x).toBeCloseTo(50);
    expect(onGoal?.z).toBeCloseTo(-2.6);
    expect(onGoal?.y).toBeCloseTo(10.5 + 2.56);
    expect(onGoal?.heading).toBeCloseTo(-Math.PI / 2);
    const small = perches.find(({ on }) => on === "goal:2");
    expect(small?.y).toBeCloseTo(10 + 2.12);
    const lamp = perches.find(({ on }) => on === "floodlight:0");
    expect(lamp?.y).toBeCloseTo(10 + 15.95);
    expect(lamp?.z).toBeCloseTo(44.9);
    expect(lamp?.x).toBeCloseTo(1.35);
    expect(Math.abs(lamp?.heading ?? 0)).toBeCloseTo(Math.PI);
  });

  it("are on the tops of trees of the right height around the pitches", () => {
    const tree = (x: number, height: number): TreeRecord => ({ x, z: 0, height, kind: 1 });
    const found = treePerches(
      [tree(60, 6.9), tree(61, 7), tree(62, 24), tree(63, 24.1), tree(94, 10), tree(96, 10)],
      pitches,
      slope,
    );
    expect(found.map(({ on }) => on)).toEqual([1, 2, 4]);
    const [first] = found;
    // The lean of a tree is at most 2.6 degrees.
    expect(first?.y).toBeGreaterThan(10.61 + 7 * 0.98);
    expect(first?.y).toBeLessThan(10.61 + 7);
    expect(Math.hypot((first?.x ?? 0) - 61, first?.z ?? 0)).toBeLessThan(7 * 0.046);
  });

  it("are at most 40 trees, from all sides of the list", () => {
    const trees = Array.from({ length: 100 }, (_, i): TreeRecord => {
      return { x: i / 2, z: 0, height: 10, kind: 0 };
    });
    const rows = treePerches(trees, pitches, slope).map(({ on }) => on);
    expect(rows).toHaveLength(34);
    expect(rows.at(-1)).toBe(99);
  });
});
