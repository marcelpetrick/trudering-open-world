// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: one picture made by code, with the shapes that the ground near the player needs and that
// the photo cannot show: stones of gravel, tufts of grass, crumbs of soil, and wide soft patches.
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
} from "three";
import type { Steps } from "../guard/steps";
import { createRng } from "../rng";

/** Width and height in pixels. */
export const PATTERN_SIZE = 512;

/** So many rows of stones are one step of the work; the browser needs a few ms for them. */
const STEP_ROWS = 16;

type Field = Float32Array;

const smooth = (t: number) => t * t * (3 - 2 * t);

// The loops below run for each of the 262,144 pixels while the game loads, so they are plain.

/** Adds soft random values with `cells` spots along each edge, which meet at the edges. */
function addNoise(field: Field, size: number, cells: number, share: number, random: () => number) {
  const knots = Float32Array.from({ length: cells * cells }, random);
  /** The knots to the left and to the right of a pixel, one after the other. */
  const between = new Float32Array(cells * size);
  const scale = cells / size;
  for (let x = 0; x < size; x++) {
    const left = Math.floor(x * scale);
    const right = (left + 1) % cells;
    const t = smooth(x * scale - left);
    for (let row = 0; row < cells * cells; row += cells) {
      between[(row / cells) * size + x] =
        (knots[row + left] as number) * (1 - t) + (knots[row + right] as number) * t;
    }
  }
  for (let y = 0; y < size; y++) {
    const above = Math.floor(y * scale);
    const north = above * size;
    const south = ((above + 1) % cells) * size;
    const t = smooth(y * scale - above);
    for (let x = 0; x < size; x++) {
      (field[y * size + x] as number) +=
        share * ((between[north + x] as number) * (1 - t) + (between[south + x] as number) * t);
    }
  }
}

/** Round stones side by side, each with a brightness of its own and a dark gap around it. */
function* stones(size: number, cells: number, random: () => number): Steps<Field> {
  const middles = Float32Array.from({ length: cells * cells * 2 }, random);
  const lights = Float32Array.from({ length: cells * cells }, random);
  const field = new Float32Array(size * size);
  for (let pixel = 0; pixel < field.length; pixel++) {
    const u = ((pixel % size) * cells) / size;
    const v = (Math.floor(pixel / size) * cells) / size;
    let nearest = Infinity;
    let second = Infinity;
    let light = 0;
    for (let r = Math.floor(v) - 1; r <= v + 1; r++) {
      const row = ((r + cells) % cells) * cells;
      for (let c = Math.floor(u) - 1; c <= u + 1; c++) {
        const stone = row + ((c + cells) % cells);
        const x = c + (middles[2 * stone] as number) - u;
        const y = r + (middles[2 * stone + 1] as number) - v;
        const away = x * x + y * y;
        if (away < nearest) {
          second = nearest;
          nearest = away;
          light = lights[stone] as number;
        } else if (away < second) second = away;
      }
    }
    const gap = (Math.sqrt(second) - Math.sqrt(nearest)) * 2.6;
    field[pixel] = smooth(Math.min(1, gap)) * (0.55 + 0.45 * light);
    if ((pixel + 1) % (STEP_ROWS * size) === 0) yield;
  }
  return field;
}

/** Writes the field with the mean 127.5, so the far, blurred copies are an even grey. */
function store(field: Field, pixels: Uint8Array, channel: number): void {
  let sum = 0;
  let squares = 0;
  for (const value of field) {
    sum += value;
    squares += value * value;
  }
  const mean = sum / field.length;
  const gain = 48 / Math.sqrt(squares / field.length - mean * mean);
  for (let at = 0; at < field.length; at++) {
    const level = 128 + gain * ((field[at] as number) - mean);
    pixels[4 * at + channel] = Math.max(0, Math.min(255, level));
  }
}

/**
 * Red: stones. Green: tufts of grass. Blue: wide soft patches. Alpha: crumbs of soil. The work is
 * done in steps (REQ-073).
 */
export function* groundPatternPixels(size: number): Steps<Uint8Array<ArrayBuffer>> {
  const random = createRng(79).next;
  const pixels = new Uint8Array(4 * size * size);
  const fine = size / 4;
  store(yield* stones(size, size / 8, random), pixels, 0);
  yield;
  /** The layers of the green, the blue and the alpha channel. */
  const layers: readonly (readonly (readonly [cells: number, share: number])[])[] = [
    [
      [size / 16, 0.5],
      [size / 8, 0.7],
      [fine, 0.8],
    ],
    [
      [4, 0.65],
      [16, 0.35],
    ],
    [
      [size / 16, 0.4],
      [fine, 0.8],
    ],
  ];
  for (const [at, parts] of layers.entries()) {
    const field = new Float32Array(size * size);
    for (const [cells, share] of parts) {
      addNoise(field, size, cells, share, random);
      yield;
    }
    store(field, pixels, at + 1);
    yield;
  }
  return pixels;
}

export function* createGroundPattern(anisotropy: number): Steps<DataTexture> {
  const pixels = yield* groundPatternPixels(PATTERN_SIZE);
  const texture = new DataTexture(pixels, PATTERN_SIZE, PATTERN_SIZE);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = NoColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}
