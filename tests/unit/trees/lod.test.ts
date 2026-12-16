// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { LOD_DISTANCES, REBIN_DISTANCE, SHADOW_DISTANCE, lodLevel } from "../../../src/trees/lod";

describe("tree levels of detail", () => {
  it("switches at 30, 80 and 250 m; trees beyond 250 m are impostors", () => {
    expect(LOD_DISTANCES).toEqual([30, 80, 250]);
    expect([0, 29.99, 30, 79.99, 80, 249.99, 250, 1400].map(lodLevel)).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3,
    ]);
  });

  it("casts shadows from trees within 160 m and re-sorts after 2 m of camera movement", () => {
    expect(SHADOW_DISTANCE).toBe(160);
    expect(REBIN_DISTANCE).toBe(2);
  });
});
