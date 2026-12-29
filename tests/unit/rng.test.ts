// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createRng, mixSeed } from "../../src/rng";

describe("seeded random numbers", () => {
  it("repeats the same sequence for the same seed", () => {
    const a = createRng(7);
    const b = createRng(7);
    const first = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(first);
    expect(createRng(8).next()).not.toBe(first[0]);
  });

  it("matches the published mulberry32 output for seed 1", () => {
    expect(createRng(1).next()).toBe(0.6270739405881613);
  });

  it("tells its state, from which the next numbers follow", () => {
    const rng = createRng(-1);
    expect(rng.state).toBe(0xffff_ffff);
    rng.int(4);
    const { state } = rng;
    expect(state).toBe(0x6d2b_79f4);
    expect(createRng(state).next()).toBe(rng.next());
  });

  it("draws integers and ranges inside their bounds", () => {
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      const n = rng.int(4);
      expect(Number.isInteger(n) && n >= 0 && n < 4).toBe(true);
      const r = rng.range(-2, 5);
      expect(r >= -2 && r < 5).toBe(true);
    }
  });

  it("mixes several numbers into one 32-bit seed", () => {
    expect(mixSeed(1, 2)).toBe(mixSeed(1, 2));
    expect(mixSeed(1, 2)).not.toBe(mixSeed(2, 1));
    expect(mixSeed(1, 2)).toBeGreaterThanOrEqual(0);
    expect(mixSeed(1, 2)).toBeLessThan(2 ** 32);
  });
});
