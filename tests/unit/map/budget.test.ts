// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: work in slices takes a small share of a fast frame, and more of a slow one, so that it
// ends in a useful time on every device.
import { describe, expect, it } from "vitest";
import { createBudget } from "../../../src/map/budget";

describe("the time for work in slices", () => {
  /** The milliseconds that each frame gets, for the time between the frames. */
  const shares = (...gaps: number[]) => {
    let time = 0;
    const budget = createBudget(() => time, 4);
    return gaps.map((gap) => {
      time += gap;
      return budget() - time;
    });
  };

  it("is the least time at 60 and at 30 frames per second", () => {
    expect(shares(16, 16, 33, 33)).toEqual([4, 4, 4, 4]);
  });

  it("is a tenth of a slow frame, up to half a second", () => {
    expect(shares(200, 200, 200).at(-1)).toBeCloseTo(20, 9);
    expect(shares(9000, 9000, 9000).at(-1)).toBe(500);
  });

  it("does not take a pause for a slow frame", () => {
    expect(shares(16, 16, 60_000, 16)).toEqual([4, 4, 4, 4]);
  });
});
