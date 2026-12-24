// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: the pictures of the inside, painted in code when a door opens: wood, tiles, cloth,
 * wallpaper, the pictures on the walls, the view from the windows and the soft shade under
 * furniture. The colour comes from the corners, so most of them are only bright and dark.
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";
import { createRng, mixSeed } from "../npc/rng";

type Pixel = readonly [number, number, number, number?];

/** Fills a texture from a function of the place, 0 to 1 from left to right and from the bottom up. */
function paint(width: number, height: number, pixel: (u: number, v: number) => Pixel): DataTexture {
  const data = new Uint8ClampedArray(width * height * 4);
  let at = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const colour = pixel((x + 0.5) / width, (y + 0.5) / height);
      // The array holds each value to 0 … 255.
      data[at++] = colour[0] * 255;
      data[at++] = colour[1] * 255;
      data[at++] = colour[2] * 255;
      data[at++] = (colour[3] ?? 1) * 255;
    }
  }
  const texture = new DataTexture(new Uint8Array(data.buffer), width, height);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Smooth noise that repeats after `period` cells. */
function noise(seed: number, period: number) {
  const rng = createRng(seed);
  const values = Float32Array.from({ length: period * period }, rng.next);
  const at = (x: number, y: number) => values[(y % period) * period + (x % period)] as number;
  return (u: number, v: number) => {
    const x = u * period;
    const y = v * period;
    const i = Math.floor(x);
    const j = Math.floor(y);
    let fx = x - i;
    let fy = y - j;
    fx *= fx * (3 - 2 * fx);
    fy *= fy * (3 - 2 * fy);
    const low = at(i, j) * (1 - fx) + at(i + 1, j) * fx;
    const high = at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx;
    return low * (1 - fy) + high * fy;
  };
}

const grey = (value: number): Pixel => [value, value, value];
const fraction = (value: number) => value - Math.floor(value);

/** Size of one repeat in metres. */
export const TILE_METRES = { wood: 0.8, planks: 1.2, tile: 0.6, cloth: 0.5, paper: 0.6 } as const;

/** The grain of furniture, along u. */
function wood(): DataTexture {
  const [grain, fine] = [noise(14, 8), noise(15, 32)];
  return paint(128, 128, (u, v) => {
    const bend = grain(fraction(u * 0.5), v) * 5;
    const lines = 0.5 + 0.5 * Math.sin((v * 9 + bend * 0.35) * 2 * Math.PI);
    return grey(0.86 + 0.07 * lines + 0.07 * fine(fraction(u * 0.25), v));
  });
}

/** Floor boards along u: six rows of boards with their own tone. */
function planks(): DataTexture {
  const [grain, fine] = [noise(11, 16), noise(12, 64)];
  const rng = createRng(13);
  const rows = Array.from({ length: 6 }, () => ({
    joint: rng.next(),
    tones: [rng.next(), rng.next()],
  }));
  return paint(256, 256, (u, v) => {
    const row = Math.min(5, Math.floor(v * 6));
    const { joint, tones } = rows[row] as (typeof rows)[number];
    const across = fraction(v * 6);
    const along = fraction(u + joint);
    const tone = tones[along < 0.5 ? 0 : 1] as number;
    const gap = across < 0.03 || across > 0.97 || Math.min(along, Math.abs(along - 0.5)) < 0.003;
    const lines =
      0.5 + 0.5 * Math.sin((v * 6 + grain(fraction(u * 0.5 + tone), v) * 1.4 + tone) * 42);
    return grey((0.78 + 0.13 * tone + 0.05 * lines + 0.05 * fine(u, v)) * (gap ? 0.62 : 1));
  });
}

/** Two by two tiles with joints. */
function tile(): DataTexture {
  const cloud = noise(21, 8);
  return paint(128, 128, (u, v) => {
    const [x, y] = [fraction(u * 2), fraction(v * 2)];
    const edge = Math.min(x, y, 1 - x, 1 - y);
    if (edge < 0.018) return grey(0.68);
    return grey((edge < 0.035 ? 0.9 : 0.96) + 0.04 * cloud(u, v));
  });
}

function cloth(): DataTexture {
  const [rough, soft] = [noise(31, 64), noise(32, 8)];
  return paint(128, 128, (u, v) => {
    const weave = 0.04 * Math.sin(u * 128 * Math.PI) * Math.sin(v * 128 * Math.PI);
    return grey(0.82 + 0.13 * rough(u, v) + 0.06 * soft(u, v) + weave);
  });
}

/** Four wallpapers: plain render, stripes, dots and leaves. */
export const PAPERS = 4;
function paper(pattern: number): DataTexture {
  const rough = noise(41, 32);
  return paint(128, 128, (u, v) => {
    const base = 0.95 + 0.04 * rough(u, v);
    if (pattern === 1) return grey(base * (fraction(u * 6) < 0.5 ? 1 : 0.9));
    const row = Math.floor(v * 4);
    const [x, y] = [fraction(u * 4 + (row % 2) / 2) - 0.5, fraction(v * 4) - 0.5];
    if (pattern === 2) return grey(base * (Math.hypot(x, y) < 0.13 ? 0.86 : 1));
    if (pattern === 3) {
      const [dx, dy] = [Math.abs(x) * 1.4 + y * 0.5, y - Math.abs(x) * 0.6];
      const leaf = Math.hypot(dx - 0.1, dy * 0.8) < 0.15 || (Math.abs(x) < 0.015 && y < 0.3);
      return grey(base * (leaf ? 0.88 : 1));
    }
    return grey(base);
  });
}

/** Pictures in one row; the last one is the slate of a blackboard. */
export const PICTURES = 8;
function art(): DataTexture {
  const cloud = noise(51, 16);
  const mix = (a: Pixel, b: Pixel, t: number): Pixel =>
    [0, 1, 2].map((i) => (a[i] as number) * (1 - t) + (b[i] as number) * t) as unknown as Pixel;
  return paint(1024, 128, (u, v) => {
    const index = Math.floor(u * PICTURES);
    const x = fraction(u * PICTURES);
    const wave = (k: number, shift: number) => Math.sin(x * k + shift);
    switch (index) {
      case 0: {
        // The Alps behind a lake.
        const peak = 0.52 + 0.2 * Math.abs(wave(5, 0.6)) + 0.05 * wave(23, 1);
        if (v > peak) return mix([0.78, 0.86, 0.93], [0.36, 0.58, 0.84], (v - 0.5) * 2);
        if (v > peak - 0.1) return [0.95, 0.96, 0.98];
        if (v > 0.34) return [0.36, 0.42, 0.5];
        return mix([0.16, 0.36, 0.42], [0.36, 0.6, 0.66], v * 3 + 0.2 * cloud(x, v));
      }
      case 1: {
        // A field of poppies.
        if (v > 0.6) return mix([0.95, 0.86, 0.66], [0.5, 0.7, 0.88], (v - 0.6) * 2.5);
        const dot = cloud(fraction(x * 3), fraction(v * 3)) > 0.68;
        return dot ? [0.83, 0.16, 0.11] : [0.33, 0.48 + 0.2 * v, 0.2];
      }
      case 2: {
        // Circles and bars.
        if (Math.hypot(x - 0.35, v - 0.6) < 0.2) return [0.86, 0.32, 0.2];
        if (Math.hypot(x - 0.62, v - 0.42) < 0.26) return [0.15, 0.3, 0.43];
        return v < 0.2 ? [0.91, 0.7, 0.28] : [0.94, 0.91, 0.84];
      }
      case 3: {
        // The towers of the Frauenkirche in the evening.
        const tower = Math.min(Math.abs(x - 0.38), Math.abs(x - 0.6));
        const dome = v < 0.74 && tower < 0.07;
        if (dome || (v < 0.82 && tower < 0.07 * Math.sqrt(Math.max(0, (0.82 - v) / 0.08))))
          return v > 0.72 ? [0.32, 0.5, 0.45] : [0.5, 0.26, 0.2];
        if (v < 0.4 && Math.abs(x - 0.49) < 0.32) return [0.42, 0.2, 0.16];
        if (v < 0.22 + 0.05 * Math.round(3 * cloud(x, 0.5))) return [0.24, 0.16, 0.2];
        return mix([0.98, 0.76, 0.45], [0.42, 0.45, 0.68], v);
      }
      case 4: {
        // A cat.
        const head = Math.hypot(x - 0.5, (v - 0.55) * 1.1) < 0.24;
        const ear = v > 0.6 && v < 0.88 && Math.abs(Math.abs(x - 0.5) - 0.17) < (0.88 - v) * 0.42;
        const eye = Math.hypot(Math.abs(x - 0.5) - 0.1, v - 0.6) < 0.04;
        if (eye) return [0.55, 0.75, 0.3];
        if (Math.hypot(x - 0.5, v - 0.49) < 0.025) return [0.85, 0.5, 0.5];
        const body = v < 0.4 && Math.abs(x - 0.5) < 0.3 - v * 0.2;
        return head || ear || body
          ? mix(
              [0.85, 0.5, 0.2],
              [0.68, 0.34, 0.12],
              Number(fraction(v * 9 + Math.abs(x - 0.5)) > 0.6),
            )
          : [0.7, 0.8, 0.78];
      }
      case 5: {
        // A map of the world for the classroom.
        const land =
          cloud(x, v * 0.6 + 0.1) * 0.7 + cloud(fraction(x * 2), fraction(v * 2)) * 0.3 > 0.52;
        return land
          ? mix([0.86, 0.78, 0.5], [0.4, 0.62, 0.36], cloud(fraction(x * 1.5), v))
          : [0.62, 0.8, 0.9];
      }
      case 6: {
        // Notices on a cork board.
        const [i, j] = [Math.floor(x * 4), Math.floor(v * 3)];
        const [a, b] = [fraction(x * 4), fraction(v * 3)];
        if (Math.min(a, 1 - a) < 0.14 || Math.min(b, 1 - b) < 0.12) return [0.72, 0.53, 0.34];
        if (fraction(b * 7) < 0.3 && a > 0.24 && a < 0.76 && b < 0.72) return [0.35, 0.36, 0.4];
        return (
          [
            [0.97, 0.96, 0.9],
            [0.99, 0.9, 0.5],
            [0.72, 0.87, 0.95],
            [0.97, 0.75, 0.72],
          ] as const
        )[(i * 3 + j) % 4] as Pixel;
      }
      default: {
        // Slate with a sum and wiped chalk.
        const chalk =
          (v > 0.6 &&
            v < 0.75 &&
            fraction(x * 9) < 0.42 &&
            x > 0.1 &&
            x < 0.62 &&
            fraction(v * 21 + Math.floor(x * 9) * 0.37) < 0.45) ||
          (Math.abs(v - 0.52) < 0.008 && x > 0.08 && x < 0.65);
        if (chalk) return [0.86, 0.88, 0.84];
        return mix([0.1, 0.23, 0.18], [0.22, 0.35, 0.29], cloud(fraction(x * 1.3), v) * 0.6);
      }
    }
  });
}

/** The view from the windows all round: a lawn, hedges, houses, trees and the sky. */
function view(seed: number): DataTexture {
  const rng = createRng(mixSeed(seed, 5));
  const cloud = noise(mixSeed(seed, 6), 16);
  const houses = Array.from({ length: 14 }, (_, i) => ({
    at: (i + 0.5 + rng.range(-0.25, 0.25)) / 14,
    half: rng.range(0.013, 0.024),
    wall: rng.range(0.415, 0.44),
    roof: rng.range(0.045, 0.07),
    tone: rng.next(),
  }));
  return paint(1024, 256, (u, v) => {
    if (v > 0.4) {
      const crown =
        0.42 + 0.05 * cloud(fraction(u * 3), 0.3) + 0.022 * cloud(fraction(u * 11), 0.7);
      const house = houses.find(({ at, half }) => Math.abs(u - at) < half * 1.12);
      if (house) {
        const { at, half, wall, roof, tone } = house;
        const x = Math.abs(u - at) / half;
        if (v < wall + 0.03 && x < 1) {
          const [a, b] = [fraction(x * 2 + 0.25), (v - 0.4) / (wall - 0.37)];
          if (a > 0.35 && a < 0.65 && b > 0.35 && b < 0.75) return [0.32, 0.38, 0.44];
          return [0.93, 0.88 - 0.05 * tone, 0.76 - 0.14 * tone];
        }
        if (v < wall + 0.03 + roof * (1 - x * 0.89)) return [0.62 - 0.15 * tone, 0.32, 0.24];
      }
      if (v < crown) {
        const leaf = 0.75 + 0.5 * cloud(fraction(u * 24), fraction(v * 12));
        return [0.27 * leaf, 0.42 * leaf, 0.2 * leaf];
      }
      const high = Math.min(1, (v - 0.42) * 2.1);
      const white = Math.max(0, cloud(fraction(u * 2), v * 0.9) - 0.52) * 1.7 * high;
      return [0.8 - 0.37 * high + white, 0.89 - 0.23 * high + white, 0.97 - 0.05 * high + white];
    }
    // The hedge in front of the houses, and the lawn.
    if (v > 0.345) {
      const leaf = 0.7 + 0.6 * cloud(fraction(u * 28), fraction(v * 16));
      return [0.2 * leaf, 0.36 * leaf, 0.15 * leaf];
    }
    const blade = 0.85 + 0.3 * cloud(fraction(u * 9), v);
    return [0.42 * blade, 0.58 * blade, 0.26 * blade];
  });
}

/** Black that fades out to all sides. */
function shade(): DataTexture {
  return paint(64, 64, (u, v) => {
    const edge = Math.min(u, v, 1 - u, 1 - v);
    const t = Math.min(1, edge / 0.22);
    return [0, 0, 0, 0.34 * t * t * (3 - 2 * t)];
  });
}

/** All pictures of a house. Dispose of them when the player leaves. */
export function createTextures(seed: number, pattern: number) {
  return {
    wood: wood(),
    planks: planks(),
    tile: tile(),
    cloth: cloth(),
    paper: paper(pattern),
    art: art(),
    view: view(seed),
    shade: shade(),
  };
}

export type Textures = ReturnType<typeof createTextures>;
