// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { finite } from "../../../src/audio/finite";

describe("finite", () => {
  it("keeps a finite number, also 0 and negatives", () => {
    expect(finite(1.5)).toBe(1.5);
    expect(finite(0)).toBe(0);
    expect(finite(-3)).toBe(-3);
  });
  it("turns NaN, Infinity and a missing value into the fallback, 0 by default", () => {
    expect(finite(Number.NaN)).toBe(0);
    expect(finite(Infinity)).toBe(0);
    expect(finite(-Infinity)).toBe(0);
    expect(finite(undefined as unknown as number)).toBe(0);
    expect(finite(Number.NaN, 7)).toBe(7);
  });
});
