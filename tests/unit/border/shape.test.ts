// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: the red line runs 5 m before the wall round the union of the circles, in whole pieces.
import { describe, expect, it } from "vitest";
import { createBorder, LINE } from "../../../src/border/shape";
import type { Circle } from "../../../src/game/worldArea";

const ONE: Circle = [10, 20, 100];

describe("one circle", () => {
  const border = createBorder([ONE]);

  it("knows how far inside the wall a place is, and the way in", () => {
    expect(border.depth(10, 20)).toBe(100);
    expect(border.depth(110, 20)).toBe(0);
    expect(border.depth(10, 130)).toBe(-10);
    expect(border.inward(105, 20)).toBeCloseTo(-Math.PI / 2, 9);
    expect(border.inward(10, -70)).toBeCloseTo(0, 9);
  });

  it("has one closed line, 5 m before the wall, with a point for each metre", () => {
    const [line = [], ...others] = border.line;
    expect(others).toEqual([]);
    expect(line).toHaveLength(Math.ceil(2 * Math.PI * 95) + 1);
    expect(line.at(-1)?.x).toBeCloseTo(line[0]?.x ?? NaN, 6);
    line.forEach(({ x, z, outX, outZ }, i) => {
      expect(border.depth(x, z)).toBeCloseTo(LINE, 9);
      expect(border.depth(x + outX, z + outZ)).toBeCloseTo(LINE - 1, 9);
      const { x: px, z: pz } = line[Math.max(0, i - 1)] ?? { x, z };
      expect(Math.hypot(x - px, z - pz)).toBeLessThanOrEqual(1);
    });
  });
});

describe("two circles that meet", () => {
  const border = createBorder([
    [0, 0, 100],
    [120, 0, 80],
  ]);

  it("counts the deeper circle, for the depth and for the way in", () => {
    expect(border.depth(60, 0)).toBe(40);
    expect(border.depth(110, 0)).toBe(70);
    expect(border.inward(190, 0)).toBeCloseTo(-Math.PI / 2, 9);
    expect(border.inward(-90, 0)).toBeCloseTo(Math.PI / 2, 9);
  });

  it("leaves out what lies in the other circle, and its ends meet", () => {
    const points = border.line.flat();
    for (const { x, z } of points) expect(border.depth(x, z)).toBeCloseTo(LINE, 3);
    const ends = border.line.flatMap((piece) => [piece[0], piece.at(-1)]);
    // The first circle is hidden round +x and the second one round -x. Its heading 0 is in the first
    // one, so that line begins and ends there.
    for (const end of ends) {
      const others = points.filter((point) => point !== end);
      const next = Math.min(
        ...others.map(({ x, z }) => Math.hypot(x - (end?.x ?? NaN), z - (end?.z ?? NaN))),
      );
      expect(next).toBeLessThan(1);
    }
    expect(points.some(({ x }) => x < -94)).toBe(true);
    expect(points.some(({ x }) => x > 194)).toBe(true);
  });
});
