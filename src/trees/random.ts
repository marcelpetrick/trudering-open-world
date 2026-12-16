// SPDX-License-Identifier: GPL-3.0-or-later

/** A uniform value in [0, 1) from an integer seed and a channel (stable integer hash). */
export function fraction(seed: number, channel: number): number {
  let bits = seed ^ Math.imul(channel, 0x9e3779b9);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 0x100000000;
}

/** A seeded sequence of uniform values in [0, 1): the same seed gives the same sequence. */
export function createRandom(seed: number): () => number {
  let step = 0;
  return () => fraction(seed, step++);
}
