// SPDX-License-Identifier: GPL-3.0-or-later
/** Seeded random numbers (mulberry32): the same seed always gives the same sequence. */
export interface Rng {
  /** A number in [0, 1). */
  next: () => number;
  /** An integer in [0, count). */
  int(count: number): number;
  /** A number in [min, max). */
  range(min: number, max: number): number;
  /** Where the sequence is now: a generator with this seed goes on in the same way. */
  readonly state: number;
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    int: (count) => Math.floor(next() * count),
    range: (min, max) => min + (max - min) * next(),
    get state() {
      return state;
    },
  };
}

/** Mixes integers into one unsigned 32-bit seed; the order counts. */
export function mixSeed(...values: number[]): number {
  let hash = 0x811c9dc5;
  for (const value of values) {
    hash = Math.imul(hash ^ (value >>> 0), 0x01000193);
    hash ^= hash >>> 13;
  }
  return hash >>> 0;
}
