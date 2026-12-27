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

  it("stay on the sports ground: big goals on a meadow far from its middle do not count", () => {
    const middle = { x: 100, z: 0 };
    const meadow = [
      [100, 300, 0, 7.32],
      [180, 300, Math.PI, 7.32],
    ] as const;
    expect(readPitches([...GOALS, ...meadow], middle)).toEqual(pitches);
    // One goal alone in front of the others does not mix up the pairs either.
    expect(readPitches([meadow[0], ...GOALS], middle)).toEqual(pitches);
    // The manifest of an old world does not name the middle.
    expect(readPitches([...GOALS, ...meadow], undefined)).toHaveLength(3);
  });

  it.each([
    ["250 m from the middle", 250, 1],
    ["farther away", 250.1, 0],
  ])("count goals up to 250 m away: %s", (_, z, count) => {
    const pair = [
      [0, z, 0, 7.32],
      [0, -z, 0, 7.32],
    ] as const;
    expect(readPitches(pair, { x: 0, z: 0 })).toHaveLength(count);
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
