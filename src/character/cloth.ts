// SPDX-License-Identifier: GPL-3.0-or-later
// Colours of the figure, shaded in code: deterministic noise, weave and wear.
import { Color } from "three";
import type { Rgb, Vec3 } from "./builder";

const color = new Color();

/** Linear RGB of an sRGB hex colour. */
export function rgb(hex: number): Rgb {
  color.setHex(hex);
  return [color.r, color.g, color.b];
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.min(Math.max(t, 0), 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Brightness scaled by k. */
export function shade(c: Rgb, k: number): Rgb {
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** A repeatable pseudo-random number in [0, 1) for a lattice point. */
export function hash(x: number, y: number, z: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

const fade = (t: number) => t * t * (3 - 2 * t);

/** Smooth value noise in [0, 1) at a point, with features about 1 unit apart. */
export function noise(p: Vec3): number {
  const [x, y, z] = p;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const corner = (dx: number, dy: number, dz: number) => hash(ix + dx, iy + dy, iz + dz);
  return lerp(
    lerp(
      lerp(corner(0, 0, 0), corner(1, 0, 0), fx),
      lerp(corner(0, 1, 0), corner(1, 1, 0), fx),
      fy,
    ),
    lerp(
      lerp(corner(0, 0, 1), corner(1, 0, 1), fx),
      lerp(corner(0, 1, 1), corner(1, 1, 1), fx),
      fy,
    ),
    fz,
  );
}

const scaled = (p: Vec3, k: number): Vec3 => [p[0] * k, p[1] * k, p[2] * k];

export const PALETTE = {
  skin: rgb(0xe3b293),
  skinDeep: rgb(0xd0927a),
  lips: rgb(0xa8655a),
  hair: rgb(0x3b2619),
  brow: rgb(0x2c1c12),
  eyeWhite: rgb(0xdcd6cc),
  iris: rgb(0x5a4030),
  pupil: rgb(0x0e0d0c),
  jacket: rgb(0x55603f),
  rib: rgb(0x434c31),
  zipper: rgb(0x22221f),
  shirt: rgb(0xd8d3c6),
  denim: rgb(0x34496d),
  denimLight: rgb(0x5c7397),
  stitch: rgb(0xb0894a),
  shoe: rgb(0x4a4d52),
  shoeTrim: rgb(0x2a2c30),
  sole: rgb(0xeae6dc),
  lace: rgb(0xdedad2),
} as const;

/** The colours of a figure: those of the player, or those of a uniform (REQ-061). */
export type Palette = Readonly<Record<keyof typeof PALETTE, Rgb>>;

/**
 * Denim: a diagonal twill, a little mottling, lighter wear on the thighs and knees (wear 0 to 1)
 * and creases darker (crease 0 to 1).
 */
export function denim(p: Vec3, wear: number, crease: number, colours: Palette = PALETTE): Rgb {
  const twill = 0.5 + 0.5 * Math.sin((p[1] + p[0] * 0.7 + p[2] * 0.7) * 900);
  const mottle = noise(scaled(p, 38));
  const base = mix(colours.denim, colours.denimLight, 0.55 * wear + 0.25 * mottle);
  return shade(base, (0.92 + 0.08 * twill) * (1 - 0.3 * crease));
}

/** Jacket cloth: a fine canvas weave with soft mottling; creases darker. */
export function canvas(p: Vec3, crease: number, colours: Palette = PALETTE): Rgb {
  const weave = 0.5 + 0.25 * Math.sin(p[1] * 1400) + 0.25 * Math.sin((p[0] + p[2]) * 1400);
  const mottle = noise(scaled(p, 30));
  return shade(colours.jacket, (0.9 + 0.06 * weave + 0.1 * mottle) * (1 - 0.28 * crease));
}

/** Knitted rib band (cuffs, hem, collar): fine vertical ridges. */
export function rib(angle: number, colours: Palette = PALETTE): Rgb {
  return shade(colours.rib, 0.85 + 0.15 * (0.5 + 0.5 * Math.cos(angle * 60)));
}

/** Skin with a faint, even mottling. */
export function skin(p: Vec3, flush = 0): Rgb {
  return mix(PALETTE.skin, PALETTE.skinDeep, flush + 0.1 * noise(scaled(p, 60)));
}

/** Hair: strands along the scalp, darker roots in the gaps. */
export function hair(u: number, v: number): Rgb {
  const strands = 0.5 + 0.5 * Math.sin(u * 2 * Math.PI * 70 + Math.sin(v * 25) * 2);
  return shade(PALETTE.hair, 0.75 + 0.35 * strands);
}
