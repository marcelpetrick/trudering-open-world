// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-079: the pattern of stones, soil and tufts that the ground near the player is made of.
import { LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping } from "three";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { allAtOnce } from "../../../src/guard/steps";
import {
  createGroundPattern,
  groundPatternPixels,
  PATTERN_SIZE,
} from "../../../src/look/groundPattern";

/** The size that the game uses: the spots have a size in pixels, so a smaller picture has fewer. */
const SIZE = PATTERN_SIZE;
const pixels = allAtOnce(groundPatternPixels(SIZE));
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
    expect(createHash("sha256").update(pixels).digest("hex")).toBe(
      "41e225db9cd63c04a1b3fb2c06d34bf0f4769f252f197d141726f148a3c71675",
    );
  });

  it("is made in many short steps, so the page can answer in between (REQ-073)", () => {
    const steps = groundPatternPixels(64);
    let count = 0;
    while (!steps.next().done) count += 1;
    // The stones take most of the time: a step for each 16 rows. Then one for each of the seven
    // layers of noise and for each of the four channels.
    expect(count).toBe(64 / 16 + 7 + 4);
  });

  it("is a repeating texture with smaller copies, and its values are no colours", () => {
    const texture = allAtOnce(createGroundPattern(4));
    expect([texture.image.width, texture.image.height]).toEqual([PATTERN_SIZE, PATTERN_SIZE]);
    expect([texture.wrapS, texture.wrapT]).toEqual([RepeatWrapping, RepeatWrapping]);
    expect(texture.minFilter).toBe(LinearMipmapLinearFilter);
    expect(texture.generateMipmaps).toBe(true);
    expect(texture.colorSpace).toBe(NoColorSpace);
    expect(texture.anisotropy).toBe(4);
    expect(texture.version).toBe(1);
  });
});
