// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the picture of the clouds of the day, made by code.
import { LinearMipmapLinearFilter, RepeatWrapping } from "three";
import { describe, expect, it } from "vitest";
import { cloudPicture, cloudTexture } from "../../../src/look/clouds";

const SIDE = 64;
const EAST = { x: 1, z: 0 };
const picture = cloudPicture(SIDE, EAST);
const at = (x: number, y: number, channel: 0 | 1) =>
  picture[2 * (((y + SIDE) % SIDE) * SIDE + ((x + SIDE) % SIDE)) + channel] as number;
const cells = Array.from(
  { length: SIDE * SIDE },
  (_, i) => [i % SIDE, Math.floor(i / SIDE)] as const,
);

describe("the picture of the clouds", () => {
  it("is the same each time, with a thickness and a light for each pixel", () => {
    expect(picture).toHaveLength(2 * SIDE * SIDE);
    expect(cloudPicture(SIDE, EAST)).toEqual(picture);
  });

  it("has thin and thick places, so there is blue sky between the clouds", () => {
    const thick = cells.map(([x, y]) => at(x, y, 0)).sort((a, b) => a - b);
    expect(thick[0]).toBeLessThan(40);
    expect(thick.at(-1)).toBeGreaterThan(215);
  });

  it("goes on without an edge where it repeats", () => {
    const step = (a: number, b: number) =>
      cells.slice(0, SIDE).reduce((sum, [i]) => sum + Math.abs(at(a, i, 0) - at(b, i, 0)), 0);
    const inside = cells.slice(1, SIDE).map(([x]) => step(x - 1, x));
    expect(step(-1, 0)).toBeLessThanOrEqual(Math.max(...inside));
  });

  it("is lit on the side of the sun and has shade on the other one", () => {
    // Where the cloud gets thicker towards the sun, it stands in its own shade.
    let [towards, away] = [0, 0];
    for (const [x, y] of cells) {
      const rise = at(x + 3, y, 0) - at(x - 3, y, 0);
      if (rise > 0) towards += at(x, y, 1) / 255 / cells.length;
      else away += at(x, y, 1) / 255 / cells.length;
    }
    expect(away).toBeGreaterThan(towards);
    const west = cloudPicture(SIDE, { x: -1, z: 0 });
    // The same clouds in another light.
    expect(west.filter((_, i) => i % 2 === 0)).toEqual(picture.filter((_, i) => i % 2 === 0));
    expect(west).not.toEqual(picture);
  });
});

it("is a texture that repeats and stays smooth far away", () => {
  const texture = cloudTexture(EAST);
  expect([texture.wrapS, texture.wrapT]).toEqual([RepeatWrapping, RepeatWrapping]);
  expect([texture.minFilter, texture.generateMipmaps]).toEqual([LinearMipmapLinearFilter, true]);
  expect(texture.version).toBe(1);
  expect(texture.image.data).toHaveLength(2 * texture.image.width * texture.image.height);
});
