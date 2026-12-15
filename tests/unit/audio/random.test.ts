// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createRandom } from "../../../src/audio/random";

describe("createRandom", () => {
  it("repeats the same sequence for the same seed", () => {
    const a = createRandom(7);
    const b = createRandom(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
  });
  it("gives a different sequence for another seed", () => {
    expect(createRandom(1)()).not.toBe(createRandom(2)());
  });
  it("stays in [0, 1) over many draws", () => {
    const random = createRandom(123);
    const values = Array.from({ length: 5000 }, () => random());
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });
  it("spreads the draws evenly (mean near one half)", () => {
    const random = createRandom(99);
    let sum = 0;
    for (let i = 0; i < 10000; i++) sum += random();
    expect(sum / 10000).toBeCloseTo(0.5, 1);
  });
});
