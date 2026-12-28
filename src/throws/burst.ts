// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: what a burst looks and sounds like: its drops, the place of its mark, how far it
 * reaches people and how loud it is. Pure.
 * It loads with the balloons (open.ts).
 */
import type { Particle } from "../fx/particles";
import { between, type Random } from "../fx/random";
import type { Burst, Load } from "./flight";

/** The paints, one after the other, and the colour of a balloon with water. */
export const PAINTS = [0xe8352e, 0xf7a51b, 0x2fa84f, 0x2476d1, 0xc23fa8, 0x18b5b0] as const;
export const WATER = 0x8fd0ff;
export const paintOf = (count: number): number => PAINTS[count % PAINTS.length] as number;

/** People this near a burst react (m). */
export const REACH: Readonly<Record<Load, number>> = { water: 2.5, paint: 1.5 };

/** Diameter of a mark, and of the one below a person or a car, which get none themselves (m). */
const MARK = { wide: 2.4, below: 1.4 };

type Range = readonly [number, number];
/** Near the camera; far away a burst is larger, see splashScale. */
const DROPS: Readonly<
  Record<
    Load,
    {
      readonly count: number;
      readonly mist: number;
      readonly speed: Range;
      readonly life: Range;
      readonly size: Range;
    }
  >
> = {
  water: { count: 36, speed: [3, 7], life: [0.5, 0.9], size: [0.3, 0.1], mist: 6 },
  paint: { count: 28, speed: [2, 5], life: [0.4, 0.7], size: [0.34, 0.12], mist: 4 },
};
/** A puff of mist grows from the first to the second size (m). */
const MIST: Range = [0.6, 2.4];
/** The drops fly out at most so far off the normal (rad). */
const SPREAD = Math.PI / 3;
/** Up to this far (m) from the camera a burst has its own size, and it never gets more times larger. */
const NEAR = 15;
const LARGEST = 3;
const SMOKE = 8;

type Vec3 = readonly [number, number, number];
type Place = Pick<Particle, "x" | "y" | "z">;

/** The particles are drawn with their numbers as they are, so these are the shares of the hex colour. */
const sharesOf = (hex: number): Pick<Particle, "r" | "g" | "b"> => ({
  r: (hex >> 16) / 255,
  g: ((hex >> 8) & 255) / 255,
  b: (hex & 255) / 255,
});

/** A unit vector at a chance angle of up to SPREAD about the normal. */
function outwards([nx, ny, nz]: Vec3, random: Random): Vec3 {
  // Even over the cap of the sphere; then two directions across the normal.
  const along = between(random, Math.cos(SPREAD), 1);
  const across = Math.sqrt(1 - along * along);
  const turn = between(random, 0, 2 * Math.PI);
  const [ax, ay, az]: Vec3 = Math.abs(ny) > 0.7 ? [1, 0, 0] : [0, 1, 0];
  const [ux, uy, uz]: Vec3 = [ny * az - nz * ay, nz * ax - nx * az, nx * ay - ny * ax];
  const length = Math.hypot(ux, uy, uz);
  const [c, s] = [(Math.cos(turn) * across) / length, (Math.sin(turn) * across) / length];
  return [
    nx * along + ux * c + (ny * uz - nz * uy) * s,
    ny * along + uy * c + (nz * ux - nx * uz) * s,
    nz * along + uz * c + (nx * uy - ny * ux) * s,
  ];
}

/**
 * How many times larger a burst is, so many metres from the camera: up to 45 m it looks as large as
 * at 15 m, so the pilot sees it, too.
 */
export const splashScale = (metres: number): number =>
  Math.min(LARGEST, Math.max(1, metres / NEAR));

/**
 * The drops of a burst, then its mist. `floor` is the height of the ground there. A larger `scale`
 * makes the same picture larger: the same number of drops flies as long, but farther.
 */
export function spray(burst: Burst, floor: number, random: Random, scale = 1): Particle[] {
  const { load, colour, x, y, z, nx, ny, nz } = burst;
  const { count, speed, life, size, mist } = DROPS[load];
  const shares = sharesOf(colour);
  const particle = (index: number): Particle => {
    const heavy = index < count;
    const way = outwards([nx, ny, nz], random);
    const fast = scale * (heavy ? between(random, ...speed) : between(random, 0.4, 1.2));
    return {
      ...{ x, y, z, floor, age: 0, glow: false, ...shares },
      ...{ vx: way[0] * fast, vy: way[1] * fast, vz: way[2] * fast },
      life: between(random, ...life),
      size0: scale * (heavy ? size[0] : MIST[0]),
      size1: scale * (heavy ? size[1] : MIST[1]),
      alpha0: heavy ? 0.95 : 0.3,
      alpha1: heavy ? 0.7 : 0,
      rise: heavy ? -9.81 * scale : 0,
      drag: heavy ? 0 : 1.5,
    };
  };
  return Array.from({ length: count + mist }, (_, index) => particle(index));
}

/** Two drops that somebody who is wet shakes off; `floor` is the height of the ground there. */
export function shakenDrops(
  { x, z }: Pick<Particle, "x" | "z">,
  floor: number,
  random: Random,
): Particle[] {
  return Array.from({ length: 2 }, (): Particle => {
    const turn = between(random, 0, 2 * Math.PI);
    const fast = between(random, 1, 2.2);
    return {
      ...{ x, y: floor + between(random, 1.1, 1.7), z, floor, age: 0, glow: false },
      ...{ vx: Math.sin(turn) * fast, vy: between(random, 0.3, 1.2), vz: Math.cos(turn) * fast },
      ...sharesOf(WATER),
      life: between(random, 0.4, 0.6),
      ...{ size0: 0.07, size1: 0.03, alpha0: 0.95, alpha1: 0.7, rise: -9.81, drag: 0 },
    };
  });
}

/** The grey puffs in front of the gun. */
export function muzzleSmoke(
  { x, y, z, heading }: Place & { readonly heading: number },
  random: Random,
): Particle[] {
  return Array.from({ length: SMOKE }, (): Particle => {
    const tone = between(random, 0.45, 0.62);
    const fast = between(random, 1.5, 5);
    return {
      ...{ x, y, z, age: 0, glow: false, r: tone, g: tone, b: tone },
      vx: Math.sin(heading) * fast + between(random, -0.4, 0.4),
      vy: between(random, -0.2, 0.5),
      vz: Math.cos(heading) * fast + between(random, -0.4, 0.4),
      life: between(random, 0.5, 1),
      ...{ size0: 0.25, size1: 1.2, alpha0: 0.5, alpha1: 0, rise: 0.4, drag: 2.5 },
    };
  });
}

/** Where the mark of a burst goes, and how wide it is (m). Cars and people get none: it lies below. */
export function markOf(
  burst: Burst,
  groundAt: (x: number, z: number) => number,
): { readonly at: Burst; readonly size: number } {
  if (burst.on !== "body" && burst.on !== "person") return { at: burst, size: MARK.wide };
  const y = groundAt(burst.x, burst.z);
  return { at: { ...burst, on: "ground", y, nx: 0, ny: 1, nz: 0 }, size: MARK.below };
}

/** The level of a sound at this distance (m), from 0 to 1. */
export const loudness = (metres: number): number =>
  metres > 200 ? 0 : Math.max(0.25, Math.min(1, 12 / metres));
