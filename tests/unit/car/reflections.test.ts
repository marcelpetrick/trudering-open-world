// SPDX-License-Identifier: GPL-3.0-or-later
import { DataUtils, EquirectangularReflectionMapping, HalfFloatType } from "three";
import { describe, expect, it } from "vitest";
import { createReflectionMap, skyColor } from "../../../src/car/reflections";

describe("reflection sky", () => {
  it("is a small equirectangular half-float texture three.js can filter", () => {
    const texture = createReflectionMap();
    expect(texture.mapping).toBe(EquirectangularReflectionMapping);
    expect(texture.type).toBe(HalfFloatType);
    expect([texture.image.width, texture.image.height]).toEqual([64, 32]);
    const data = texture.image.data as Uint16Array;
    expect(data).toHaveLength(64 * 32 * 4);
    const channel = (row: number, column: number, index: number) =>
      DataUtils.fromHalfFloat(data[(row * 64 + column) * 4 + index] as number);
    // The top row is sky blue, the bottom row dark ground; alpha is opaque.
    expect(channel(31, 0, 2)).toBeGreaterThan(channel(31, 0, 0));
    expect(channel(0, 0, 0)).toBeLessThan(0.2);
    expect(channel(5, 5, 3)).toBe(1);
    expect(texture.version).toBeGreaterThan(0);
    // All cars share one, because three.js needs 42 draw calls to filter it (REQ-077).
    expect(createReflectionMap()).toBe(texture);
  });

  it("has a bright sun, a pale horizon, a blue zenith and a dark ground", () => {
    const [sunRed] = skyColor(Math.sin(0.9), 2.2);
    expect(sunRed).toBeGreaterThan(5);
    const [horizonRed, , horizonBlue] = skyColor(0, 0);
    expect(horizonRed).toBeGreaterThan(0.6);
    expect(horizonBlue).toBeGreaterThan(horizonRed);
    const [zenithRed, , zenithBlue] = skyColor(1, 0);
    expect(zenithBlue).toBeGreaterThan(3 * zenithRed);
    const [groundRed] = skyColor(-0.8, 0);
    expect(groundRed).toBeLessThan(0.1);
    // Away from the sun nothing exceeds plain sky brightness.
    expect(skyColor(0.3, 2.2 + Math.PI)[0]).toBeLessThan(1);
  });
});
