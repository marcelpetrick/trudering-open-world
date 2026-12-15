// SPDX-License-Identifier: GPL-3.0-or-later
/** A small seeded random generator (mulberry32), so effects and their tests repeat. */
export type Random = () => number;

export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number from min to max. */
export function between(random: Random, min: number, max: number): number {
  return min + (max - min) * random();
}
