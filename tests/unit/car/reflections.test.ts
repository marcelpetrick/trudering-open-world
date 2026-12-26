// SPDX-License-Identifier: GPL-3.0-or-later
import { DataUtils, EquirectangularReflectionMapping, HalfFloatType } from "three";
import { describe, expect, it, vi } from "vitest";
import { createReflectionMap, repaintReflections, skyColor } from "../../../src/car/reflections";
import { DAY, light } from "../../../src/look/light";

const { x: EAST, y: UP, z: SOUTH } = DAY.toSun;
/** The sun by day as skyColor takes it: the sine of its height, and its angle in the picture. */
const SUN = {
  elevation: UP / Math.hypot(EAST, UP, SOUTH),
  azimuth: Math.atan2(SOUTH, EAST) + Math.PI,
};

/** Where three.js looks for the sun in an equirectangular picture: across, and up. */
function sunInPicture({ x, y, z }: { x: number; y: number; z: number }) {
  return {
    column: Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 0.5) * 64),
    row: Math.floor((Math.asin(y / Math.hypot(x, y, z)) / Math.PI + 0.5) * 32),
  };
}

describe("reflection sky", () => {
  it("REQ-079 has the sun where the sun of the world stands", () => {
    const { data } = createReflectionMap().image;
    const brightest = () => {
      const red = Array.from({ length: 64 * 32 }, (_, pixel) =>
        DataUtils.fromHalfFloat((data as Uint16Array)[4 * pixel] as number),
      );
      const pixel = red.indexOf(Math.max(...red));
      return { column: pixel % 64, row: Math.floor(pixel / 64) };
    };
    expect(brightest()).toEqual(sunInPicture(DAY.toSun));
    const toSun = { x: 60, y: 40, z: -90 };
    light.set({ toSun });
    repaintReflections();
    expect(brightest()).toEqual(sunInPicture(toSun));
    light.set(DAY);
    repaintReflections();
  });

  it("REQ-079 is painted again with the light of the world, once there is one", () => {
    repaintReflections();
    const texture = createReflectionMap();
    const { version } = texture;
    const zenith = () =>
      DataUtils.fromHalfFloat((texture.image.data as Uint16Array)[31 * 64 * 4 + 2] as number);
    const day = zenith();
    // three.js keeps the filtered map until the texture is disposed.
    const forget = vi.fn();
    texture.addEventListener("dispose", forget);
    const [glare] = skyColor(SUN.elevation, SUN.azimuth);
    light.set({ sun: 0, sky: 0.5 });
    const [none] = skyColor(SUN.elevation, SUN.azimuth);
    expect(none).toBeLessThan(glare / 10);
    expect(zenith()).toBe(day);
    repaintReflections();
    expect(zenith()).toBeCloseTo(day / 2, 3);
    expect(texture.version).toBe(version + 1);
    expect(forget).toHaveBeenCalledOnce();
    texture.removeEventListener("dispose", forget);
    light.set(DAY);
    repaintReflections();
    expect(zenith()).toBe(day);
  });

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
    const [sunRed] = skyColor(SUN.elevation, SUN.azimuth);
    expect(sunRed).toBeGreaterThan(5);
    const [horizonRed, , horizonBlue] = skyColor(0, 0);
    expect(horizonRed).toBeGreaterThan(0.6);
    expect(horizonBlue).toBeGreaterThan(horizonRed);
    const [zenithRed, , zenithBlue] = skyColor(1, 0);
    expect(zenithBlue).toBeGreaterThan(3 * zenithRed);
    const [groundRed] = skyColor(-0.8, 0);
    expect(groundRed).toBeLessThan(0.1);
    // Away from the sun nothing exceeds plain sky brightness.
    expect(skyColor(0.3, SUN.azimuth + Math.PI)[0]).toBeLessThan(1);
  });
});
