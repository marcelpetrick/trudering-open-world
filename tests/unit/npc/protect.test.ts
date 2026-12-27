// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026: who takes part in something is not taken away to make the crowd smaller.
import { describe, expect, it } from "vitest";
import { createNpcLayer } from "../../../src/npc";
import { createProtection } from "../../../src/npc/protect";
import { town } from "./fixtures";

describe("who is protected", () => {
  it("is nobody without a test, and whoever one of the tests names", () => {
    const { protect, isProtected } = createProtection();
    expect(isProtected(1)).toBe(false);
    protect((id) => id === 1);
    protect((id) => id === 2);
    expect([1, 2, 3].map(isProtected)).toEqual([true, true, false]);
  });

  it("ends for each test on its own, also when the same test came twice", () => {
    const { protect, isProtected } = createProtection();
    const first = (id: number) => id === 1;
    const endFirst = protect(first);
    const endAgain = protect(first);
    protect((id) => id === 2);
    endFirst();
    endFirst();
    expect([1, 2].map(isProtected)).toEqual([true, true]);
    endAgain();
    expect([1, 2].map(isProtected)).toEqual([false, true]);
  });

  it("belongs to a layer, each layer for itself", () => {
    const [layer, other] = [4, 5].map((seed) =>
      createNpcLayer(town(), { heightAt: () => 0, seed }),
    );
    if (!layer || !other) throw new Error("no layer");
    const end = layer.protection.protect((id) => id === 7);
    expect([7, 8].map(layer.protection.isProtected)).toEqual([true, false]);
    expect(other.protection.isProtected(7)).toBe(false);
    end();
    expect(layer.protection.isProtected(7)).toBe(false);
  });
});
