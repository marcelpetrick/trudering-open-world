// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { MAX_PIXEL_RATIO, choosePixelRatio, viewportSize } from "../../src/viewport";

describe("choosePixelRatio", () => {
  it("keeps a ratio inside the range", () => {
    expect(choosePixelRatio(1.25, MAX_PIXEL_RATIO)).toBe(1.25);
  });
  it("caps high-density screens at the 1.5 of the game", () => {
    expect(choosePixelRatio(1.5, MAX_PIXEL_RATIO)).toBe(1.5);
    expect(choosePixelRatio(3, MAX_PIXEL_RATIO)).toBe(1.5);
  });
  it("uses a given cap", () => {
    expect(choosePixelRatio(3, 1.25)).toBe(1.25);
  });
  it("REQ-073 takes its share under load, also below 1", () => {
    expect(choosePixelRatio(2, MAX_PIXEL_RATIO, 1)).toBe(1.5);
    expect(choosePixelRatio(2, MAX_PIXEL_RATIO, 0.7)).toBeCloseTo(1.05, 10);
    expect(choosePixelRatio(1, MAX_PIXEL_RATIO, 0.85)).toBe(0.85);
    expect(choosePixelRatio(Number.NaN, MAX_PIXEL_RATIO, 0.85)).toBe(0.85);
  });
  it("never goes below 1", () => {
    expect(choosePixelRatio(0.5, MAX_PIXEL_RATIO)).toBe(1);
  });
  it("falls back to 1 for values that are not finite numbers", () => {
    expect(choosePixelRatio(Number.NaN, MAX_PIXEL_RATIO)).toBe(1);
    expect(choosePixelRatio(Number.POSITIVE_INFINITY, MAX_PIXEL_RATIO)).toBe(1);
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
