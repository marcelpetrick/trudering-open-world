// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { FACADE_PALETTE, facadeColor, windowGrid } from "../../../src/look/facade";

describe("facades", () => {
  it("chooses a stable palette colour from a building's position", () => {
    expect(FACADE_PALETTE).toEqual([0xe9e3d6, 0xd7bda4, 0xe2caaf, 0xddd8cd, 0xcfbfae, 0xe7d1b3]);
    expect(facadeColor(0, 0)).toBe(0xe9e3d6);
    expect(facadeColor(0.1, -0.3)).toBe(0xe9e3d6);
    expect(facadeColor(1, 0)).toBe(0xd7bda4);
    expect(facadeColor(0, 1)).toBe(0xe7d1b3);
    expect(facadeColor(-1, 0)).toBe(0xddd8cd);
  });

  it("fits equal bays across the wall and counts full storeys", () => {
    expect(windowGrid(10, 9.5)).toEqual({ bayCount: 3, bayWidth: 10 / 3, storeyCount: 3 });
    expect(windowGrid(7.1, 6)).toEqual({ bayCount: 2, bayWidth: 3.55, storeyCount: 2 });
    expect(windowGrid(7.5, 6)).toEqual({ bayCount: 3, bayWidth: 2.5, storeyCount: 2 });
    expect(windowGrid(2, 3.5)).toEqual({ bayCount: 1, bayWidth: 2, storeyCount: 1 });
  });

  it("suppresses windows below the height cutoff and on degenerate walls", () => {
    expect(windowGrid(9, 3.499)).toEqual({ bayCount: 3, bayWidth: 3, storeyCount: 0 });
    expect(windowGrid(0, 9)).toEqual({ bayCount: 0, bayWidth: 0, storeyCount: 0 });
    expect(windowGrid(-1, 9)).toEqual({ bayCount: 0, bayWidth: 0, storeyCount: 0 });
  });
});
