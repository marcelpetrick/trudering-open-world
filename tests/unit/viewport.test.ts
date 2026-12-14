// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { choosePixelRatio, viewportSize } from "../../src/viewport";

describe("choosePixelRatio", () => {
  it("keeps a ratio inside the range", () => {
    expect(choosePixelRatio(1.5)).toBe(1.5);
  });
  it("caps high-density screens at 2 by default", () => {
    expect(choosePixelRatio(3)).toBe(2);
  });
  it("uses a given cap", () => {
    expect(choosePixelRatio(3, 1.25)).toBe(1.25);
  });
  it("never goes below 1", () => {
    expect(choosePixelRatio(0.5)).toBe(1);
  });
  it("falls back to 1 for values that are not finite numbers", () => {
    expect(choosePixelRatio(Number.NaN)).toBe(1);
    expect(choosePixelRatio(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("viewportSize", () => {
  it("returns whole pixels and the aspect ratio", () => {
    expect(viewportSize(1280.6, 720.2)).toEqual({ width: 1280, height: 720, aspect: 1280 / 720 });
  });
  it("keeps at least one pixel so the aspect stays finite", () => {
    expect(viewportSize(0, 0)).toEqual({ width: 1, height: 1, aspect: 1 });
    expect(viewportSize(800, -5)).toEqual({ width: 800, height: 1, aspect: 800 });
  });
});
