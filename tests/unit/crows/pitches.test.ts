// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { onSportsGround, pointOnPitch, readPitches } from "../../../src/crows/pitches";

/** One pitch of 100 m along x around (0, 0), and one of 90 m along z around (200, 0). */
const GOALS = [
  [50, 0, Math.PI, 7.32],
  [-50, 0, 0, 7.32],
  [200, 45, -Math.PI / 2, 7.32],
  [200, -45, Math.PI / 2, 7.32],
  [300, 0, 0, 5],
  [330, 0, Math.PI, 5],
] as const;

describe("the pitches of the sports ground (REQ-070)", () => {
  const pitches = readPitches(GOALS);

  it("come from the pairs of big goals; the small goals of other places do not count", () => {
    expect(pitches).toHaveLength(2);
    const [first, second] = pitches;
    expect(first).toMatchObject({ x: 0, z: 0, half: 50, wide: 32.5 });
    expect(second).toMatchObject({ x: 200, z: 0, half: 45, wide: 29.25 });
    expect(Math.abs(first?.ax ?? 0)).toBeCloseTo(1);
    expect(Math.abs(second?.az ?? 0)).toBeCloseTo(1);
    expect(readPitches([GOALS[0]])).toEqual([]);
  });

  it.each([
    ["in the middle", 0, 0, true],
    ["20 m behind the goal", 69.9, 0, true],
    ["farther behind it", 70.1, 0, false],
    ["20 m beside the pitch", 0, 52.4, true],
    ["farther beside it", 0, 52.6, false],
    ["on the turned pitch", 200, 64.9, true],
    ["behind the turned pitch", 200, 65.1, false],
    ["at a small goal", 300, 0, false],
  ])("%s", (_, x, z, inside) => {
    expect(onSportsGround(pitches, x, z)).toBe(inside);
  });

  it("gives places on the grass for two numbers from 0 to 1", () => {
    const [first] = pitches;
    if (!first) throw new Error("no pitch");
    expect(pointOnPitch(first, 0.5, 0.5)).toEqual({ x: 0, z: 0 });
    for (const [a, b] of [
      [0, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      const { x, z } = pointOnPitch(first, a, b);
      expect(Math.abs(x)).toBeCloseTo(45);
      expect(Math.abs(z)).toBeCloseTo(29.25);
    }
  });
});
