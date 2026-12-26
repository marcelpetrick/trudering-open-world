// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: the curves of the car bodies pass their points and never swing past them.
import { describe, expect, it } from "vitest";
import { sample } from "../../../src/cars/carCurve";

describe("REQ-077 curves", () => {
  const curve = sample([
    [0, 1],
    [1, 3],
    [2, 3],
    [4, 0],
  ]);

  it("pass through their points and are level beyond the ends", () => {
    expect([0, 1, 2, 4].map(curve)).toEqual([1, 3, 3, 0]);
    expect([-1, 5].map(curve)).toEqual([1, 0]);
  });

  it("stay between two neighbouring points", () => {
    for (let at = 0; at <= 4; at += 0.05) {
      expect(curve(at)).toBeGreaterThanOrEqual(0);
      expect(curve(at)).toBeLessThanOrEqual(3);
    }
    // Between two equal points it is level.
    expect(curve(1.5)).toBe(3);
  });

  it("are a straight line through points on a line, and level with a single point", () => {
    const line = sample([
      [0, 0],
      [1, 2],
      [3, 6],
    ]);
    expect(line(0.25)).toBeCloseTo(0.5, 12);
    expect(line(2.2)).toBeCloseTo(4.4, 12);
    expect([-1, 0, 1].map(sample([[0, 7]]))).toEqual([7, 7, 7]);
  });
});
