// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: two engines together are at most 2 dB louder than the louder one of them alone.
import { describe, expect, it } from "vitest";
import { engineShare } from "../../../src/audio/together";

const LEVELS = [0.001, 0.05, 0.27, 0.45, 0.9];
/** The most that two engines can add up to: both swing in step. */
const together = (a: number, b: number) => a * engineShare(a, [b]) + b * engineShare(b, [a]);

describe("the share of an engine", () => {
  it("is all of it while no other engine runs", () => {
    for (const own of [0, ...LEVELS]) {
      expect(engineShare(own, [])).toBe(1);
      expect(engineShare(own, [0])).toBe(1);
    }
  });

  it("keeps two engines within 2 dB of the louder one, also when both swing in step", () => {
    for (const a of LEVELS) {
      for (const b of LEVELS) {
        const decibels = 20 * Math.log10(together(a, b) / Math.max(a, b));
        expect(decibels).toBeLessThanOrEqual(2 + 1e-9);
        // Nobody loses their engine: the louder one is never quieter than it needs to be.
        expect(decibels).toBeGreaterThanOrEqual(0);
      }
    }
    expect(20 * Math.log10(together(0.9, 0.9) / 0.9)).toBeCloseTo(2, 9);
  });

  it("is the same for both, and hardly less than 1 beside an engine that idles", () => {
    expect(engineShare(0.9, [0.27])).toBe(engineShare(0.27, [0.9]));
    expect(engineShare(0.9, [0.27])).toBeCloseTo(0.968, 3);
    expect(engineShare(0.9, [0.9])).toBeCloseTo(0.629, 3);
    expect(engineShare(0.9, [0.1])).toBe(1);
  });
});
