// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the pattern of stones, soil and tufts that the ground near the player is made of.
import { LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping } from "three";
import { describe, expect, it } from "vitest";
import {
  createGroundPattern,
  groundPatternPixels,
  PATTERN_SIZE,
} from "../../../src/look/groundPattern";

/** The size that the game uses: the spots have a size in pixels, so a smaller picture has fewer. */
const SIZE = PATTERN_SIZE;
const pixels = groundPatternPixels(SIZE);
const CHANNELS = [
  ["stones", 0],
  ["tufts", 1],
  ["patches", 2],
  ["soil", 3],
] as const;
const at = (x: number, y: number, channel: number) =>
  pixels[4 * ((y % SIZE) * SIZE + (x % SIZE)) + channel] as number;
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const values = CHANNELS.map(([, channel]) =>
  Array.from({ length: SIZE * SIZE }, (_, place) => pixels[4 * place + channel] as number),
);
const all = (channel: number) => values[channel] as number[];

describe("pattern of the ground (REQ-079)", () => {
  it.each(CHANNELS)(
    "%s keep the mean brightness, so no ring shows where they fade",
    (_, channel) => {
      expect(Math.abs(mean(all(channel)) - 127.5)).toBeLessThan(1.5);
    },
  );

  it.each(CHANNELS)("%s have contrast", (_, channel) => {
    const levels = all(channel);
    const middle = mean(levels);
    expect(Math.sqrt(mean(levels.map((v) => (v - middle) ** 2)))).toBeGreaterThan(20);
  });

  it.each(CHANNELS)("%s meet at the edges of the picture without a seam", (_, channel) => {
    const step = (x: number) =>
      mean(
        Array.from({ length: SIZE }, (_, y) => Math.abs(at(x, y, channel) - at(x + 1, y, channel))),
      );
    const inside = mean(Array.from({ length: SIZE - 1 }, (_, x) => step(x)));
    expect(step(SIZE - 1)).toBeLessThan(inside * 1.6);
  });

  it.each(CHANNELS.filter(([name]) => name !== "patches"))(
    "%s have no large spots that would repeat in the view from the air",
    (_, channel) => {
      const quarter = SIZE / 4;
      for (let block = 0; block < 16; block++) {
        const [left, top] = [(block % 4) * quarter, Math.floor(block / 4) * quarter];
        const values = Array.from({ length: quarter * quarter }, (_, n) =>
          at(left + (n % quarter), top + Math.floor(n / quarter), channel),
        );
        expect(Math.abs(mean(values) - 127.5)).toBeLessThan(14);
      }
    },
  );

  it("is the same in every run", () => {
    expect(Buffer.compare(groundPatternPixels(SIZE), pixels)).toBe(0);
  });

  it("is a repeating texture with smaller copies, and its values are no colours", () => {
    const texture = createGroundPattern(4);
    expect([texture.image.width, texture.image.height]).toEqual([PATTERN_SIZE, PATTERN_SIZE]);
    expect([texture.wrapS, texture.wrapT]).toEqual([RepeatWrapping, RepeatWrapping]);
    expect(texture.minFilter).toBe(LinearMipmapLinearFilter);
    expect(texture.generateMipmaps).toBe(true);
    expect(texture.colorSpace).toBe(NoColorSpace);
    expect(texture.anisotropy).toBe(4);
    expect(texture.version).toBe(1);
  });
});
