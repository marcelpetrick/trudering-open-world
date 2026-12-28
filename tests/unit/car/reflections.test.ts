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

const [WIDTH, HEIGHT] = [128, 64];

/** Where three.js looks for the sun in an equirectangular picture: across, and up. */
function sunInPicture({ x, y, z }: { x: number; y: number; z: number }) {
  return {
    column: Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 0.5) * WIDTH),
    row: Math.floor((Math.asin(y / Math.hypot(x, y, z)) / Math.PI + 0.5) * HEIGHT),
  };
}

describe("reflection sky", () => {
  it("REQ-079 has the sun where the sun of the world stands", () => {
    const { data } = createReflectionMap().image;
    const brightest = () => {
      const red = Array.from({ length: WIDTH * HEIGHT }, (_, pixel) =>
        DataUtils.fromHalfFloat((data as Uint16Array)[4 * pixel] as number),
      );
      const pixel = red.indexOf(Math.max(...red));
      return { column: pixel % WIDTH, row: Math.floor(pixel / WIDTH) };
    };
    expect(brightest()).toEqual(sunInPicture(DAY.toSun));
    // In the middle of a pixel.
    const toSun = { x: 60, y: 40, z: -85 };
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
      DataUtils.fromHalfFloat(
        (texture.image.data as Uint16Array)[(HEIGHT - 1) * WIDTH * 4 + 2] as number,
      );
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

  it("REQ-079 paints nothing before the first car asks for its picture", async () => {
    vi.resetModules();
    const fresh = await import("../../../src/car/reflections");
    fresh.repaintReflections();
    expect(fresh.createReflectionMap().version).toBe(1);
  });

  it("is a small equirectangular half-float texture three.js can filter", () => {
    const texture = createReflectionMap();
    expect(texture.mapping).toBe(EquirectangularReflectionMapping);
    expect(texture.type).toBe(HalfFloatType);
    expect([texture.image.width, texture.image.height]).toEqual([WIDTH, HEIGHT]);
    const data = texture.image.data as Uint16Array;
    expect(data).toHaveLength(WIDTH * HEIGHT * 4);
    const channel = (row: number, column: number, index: number) =>
      DataUtils.fromHalfFloat(data[(row * WIDTH + column) * 4 + index] as number);
    // The top row is sky blue, the bottom row dark ground; alpha is opaque.
    expect(channel(HEIGHT - 1, 0, 2)).toBeGreaterThan(channel(HEIGHT - 1, 0, 0));
    expect(channel(0, 0, 0)).toBeLessThan(0.2);
    expect(channel(5, 5, 3)).toBe(1);
    expect(texture.version).toBeGreaterThan(0);
    // All cars share one, because three.js needs 42 draw calls to filter it (REQ-077).
    expect(createReflectionMap()).toBe(texture);
  });

  it("has a bright sun, a blue zenith and a dark road", () => {
    const [sunRed] = skyColor(SUN.elevation, SUN.azimuth);
    expect(sunRed).toBeGreaterThan(5);
    const [zenithRed, , zenithBlue] = skyColor(1, 0);
    expect(zenithBlue).toBeGreaterThan(3 * zenithRed);
    const [groundRed] = skyColor(-0.8, 0);
    expect(groundRed).toBeLessThan(0.1);
    // Away from the sun nothing is brighter than a cloud, and no wall as bright as the sky over it.
    for (let azimuth = 0; azimuth < 2 * Math.PI; azimuth += 0.05)
      expect(Math.max(...skyColor(0.6, SUN.azimuth + Math.PI + azimuth / 9))).toBeLessThan(1.8);
    const sky = Math.min(...[0, 1, 2, 3, 4, 5, 6].map((azimuth) => skyColor(0.302, azimuth)[0]));
    expect(sky).toBeGreaterThan(1.2 * skyColor(0.05, SUN.azimuth + Math.PI)[0]);
  });

  it("REQ-079 mirrors a street: houses and trees on the horizon, a kerb and the road", () => {
    const turn = Array.from({ length: 720 }, (_, i) => (i * Math.PI) / 360);
    const kindAt = (elevation: number, azimuth: number) => {
      const [red, green, blue] = skyColor(elevation, azimuth);
      return blue > red ? "sky" : green > red ? "tree" : "house";
    };
    const kinds = (elevation: number) => new Set(turn.map((azimuth) => kindAt(elevation, azimuth)));
    // At eye level there is no gap. The roofs and the crowns end at different heights.
    expect(kinds(0.05)).toEqual(new Set(["house", "tree"]));
    expect(kinds(0.24)).toEqual(new Set(["house", "tree", "sky"]));
    expect(kinds(0.4)).toEqual(new Set(["sky"]));
    // The walls that the sun shines on are more than twice as bright as those before it.
    const walls = turn.filter((azimuth) => kindAt(0.05, azimuth) === "house");
    const bright = walls.map((azimuth) => skyColor(0.05, azimuth)[0]);
    const [least, most] = [Math.min(...bright), Math.max(...bright)];
    expect(most).toBeGreaterThan(2 * least);
    const lit = walls[bright.indexOf(most)] as number;
    expect(Math.cos(lit - SUN.azimuth)).toBeLessThan(-0.8);
    // The pavement at the houses is brighter than the road in the middle.
    expect(skyColor(-0.05, 1)[0]).toBeGreaterThan(2 * skyColor(-0.3, 1)[0]);
  });

  it("REQ-079 has no seam behind the first and the last column", () => {
    for (const elevation of [-0.2, 0.05, 0.2, 0.5, 0.8])
      expect(skyColor(elevation, 0)).toEqual(
        skyColor(elevation, 2 * Math.PI).map((value) => expect.closeTo(value, 6) as number),
      );
  });
});
