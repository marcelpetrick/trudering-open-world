// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: which tufts of grass and which flowers stand in a square of the map. All of it follows
 * from the place alone, so a square looks the same whenever the player comes back.
 */
import { fraction } from "../trees/random";

/** Edge of a square (m). */
export const CELL = 2;
/** Tufts in a square full of grass: 11 on each square metre, with 8 blades each. */
export const TUFTS = 44;
/** Tufts are drawn in groups of so many. */
export const CHUNK = 4;
/** Numbers of a tuft: x, y, z and its height (m), then its kind, its end, its birth and its shade. */
export const TUFT_NUMBERS = 8;
/** Farther than this from the camera there is no blade, and nearer than FULL there are all (m). */
export const REACH = 22;
const FULL = 7;

/** What a tuft is. The shader makes the head of a flower out of the last blades of its tuft. */
export const KINDS = ["grass", "daisy", "dandelion", "poppy", "cornflower", "oxeye"] as const;
type Kind = (typeof KINDS)[number];
/** The flowers of a mown lawn and of long grass, each with its share. */
const LAWN_FLOWERS: readonly (readonly [Kind, number])[] = [
  ["daisy", 0.72],
  ["dandelion", 1],
];
const WILD_FLOWERS: readonly (readonly [Kind, number])[] = [
  ["poppy", 0.3],
  ["cornflower", 0.55],
  ["oxeye", 0.85],
  ["dandelion", 1],
];

/** Mown and long grass (m), and how far the height of a tuft differs from it. */
const MOWN = 0.07;
const LONG = 0.3;
const UNEVEN = 0.3;
/** The shade of a tuft on a verge: the ground below has a colour of its own there. */
const VERGE_SHADE = 2;

/** What the meadow asks of the world. */
export interface MeadowGround {
  /** The share of lawn around a place, from 0 to 1 (the map of lawnBits.ts). */
  readonly lawnAt: (x: number, z: number) => number;
  /** A street, a path, a house, a court or a ramp is bare. A verge has grass, whatever the map says. */
  readonly coverAt: (x: number, z: number) => "bare" | "verge" | undefined;
  readonly heightAt: (x: number, z: number) => number;
  /** From 0, a garden that is mown, to 1, open land far from all houses. */
  readonly openAt: (x: number, z: number) => number;
}

const smooth = (low: number, high: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
const placeSeed = (x: number, z: number) => Math.imul(x, 0x85ebca6b) ^ Math.imul(z, 0x27d4eb2f);

/** Patches with soft edges, about 1 wide, from 0 to 1. */
export function patches(x: number, z: number): number {
  const [left, top] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [smooth(0, 1, x - left), smooth(0, 1, z - top)];
  const at = (i: number, j: number) => fraction(placeSeed(left + i, top + j), 11);
  const north = at(0, 0) * (1 - u) + at(1, 0) * u;
  return north * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
}

/** The last tufts of a square end first, so the grass gets thin with the distance. */
export const endOf = (share: number) => REACH - (REACH - FULL) * Math.sqrt(share);

/** The blades of a tuft stand within this of its foot (m), so that they cover the ground evenly. */
export const SPREAD = 0.17;
/** They lean out a little farther, and a street is farther away than that (m). */
const MARGIN = SPREAD + 0.02;
const CORNERS = [-MARGIN, MARGIN] as const;

/** The cover below a whole tuft: bare as soon as a blade can reach something bare. */
function coverOf(ground: MeadowGround, x: number, z: number, edges: boolean) {
  let cover = ground.coverAt(x, z);
  if (cover === "bare" || !edges) return cover;
  for (const dx of CORNERS)
    for (const dz of CORNERS) {
      cover = ground.coverAt(x + dx, z + dz);
      if (cover === "bare") return cover;
    }
  return cover;
}

/** Lines of places across a square, close enough to find every path. */
const LINES = 4;

/**
 * What covers a square: `one` tells that it is the same everywhere, so that no tuft has to ask, and
 * `edges` that something bare can begin in it, so that each tuft looks around itself.
 */
function coverOfSquare(ground: MeadowGround, cx: number, cz: number) {
  const cover = ground.coverAt(cx * CELL, cz * CELL);
  let [one, edges] = [true, cover === "bare"];
  for (let i = 0; i < LINES; i++)
    for (let j = 0; j < LINES; j++) {
      const [x, z] = [(cx + i / (LINES - 1)) * CELL, (cz + j / (LINES - 1)) * CELL];
      const here = ground.coverAt(x, z);
      one &&= here === cover;
      edges ||= here === "bare";
      if (edges && !one) return { cover, one, edges };
    }
  return { cover, one, edges };
}

/** The kind of a tuft. Flowers stand together, more of them in long grass. */
function kindOf(x: number, z: number, long: number, seed: number): Kind {
  // Most tufts are grass whatever the patch says, and the patch takes long to know.
  const [rare, most] = [fraction(seed, 4) - 0.006, 0.1 + 0.12 * long];
  if (rare >= most || rare >= most * smooth(0.45, 0.8, patches(x / 5 + 31, z / 5))) return "grass";
  const which = fraction(seed, 5);
  const list = long > 0.4 ? WILD_FLOWERS : LAWN_FLOWERS;
  return (list.find(([, upTo]) => which < upTo) as (typeof list)[number])[0];
}

/** So much of its height a flower stands above the grass, and at least so high (m). */
const FLOWER = { over: 1.25, least: 0.07 };

/**
 * Writes the tufts of the square (cx, cz) to `row`, those that are seen farthest first, and tells
 * how many there are and between which heights they stand.
 */
export function plantCell(
  ground: MeadowGround,
  cx: number,
  cz: number,
  born: number,
  row: Float32Array,
): { count: number; low: number; high: number } {
  const cell = placeSeed(cx, cz);
  const [shiftX, shiftZ] = [fraction(cell, 1), fraction(cell, 2)];
  const square = coverOfSquare(ground, cx, cz);
  // It changes too little within a square to ask for each tuft.
  const land = ground.openAt((cx + 0.5) * CELL, (cz + 0.5) * CELL);
  let [count, low, high] = [0, Infinity, -Infinity];
  if (square.one && square.edges) return { count, low, high };
  for (let n = 0; n < TUFTS; n++) {
    // Any first part of this row of places is spread evenly over the square.
    const [left, top] = [shiftX + n * 0.7548776662466927, shiftZ + n * 0.5698402909980532];
    const x = (cx + left - Math.floor(left)) * CELL;
    const z = (cz + top - Math.floor(top)) * CELL;
    const seed = cell + n * 7919;
    const lawn = ground.lawnAt(x, z) > fraction(seed, 3);
    const cover = square.one ? square.cover : coverOf(ground, x, z, square.edges);
    if (cover === "bare" || !(lawn || cover === "verge")) continue;
    const verge = cover === "verge";
    const open = verge ? 0 : land;
    const long = open > 0 ? open * smooth(0.42, 0.62, patches(x / 9, z / 9)) : 0;
    const kind = verge ? "grass" : kindOf(x, z, long, seed);
    const grown = (MOWN + (LONG - MOWN) * long) * (1 + UNEVEN * (2 * fraction(seed, 6) - 1));
    const height = kind === "grass" ? grown : Math.max(FLOWER.least, FLOWER.over * grown);
    const y = ground.heightAt(x, z);
    const at = count * TUFT_NUMBERS;
    row[at] = x;
    row[at + 1] = y;
    row[at + 2] = z;
    row[at + 3] = height;
    row[at + 4] = KINDS.indexOf(kind);
    row[at + 5] = endOf(n / TUFTS);
    row[at + 6] = born;
    row[at + 7] = fraction(seed, 7) + (verge ? VERGE_SHADE : 0);
    low = Math.min(low, y);
    high = Math.max(high, y + height);
    count += 1;
  }
  return { count, low, high };
}
