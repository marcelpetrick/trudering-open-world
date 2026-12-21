// SPDX-License-Identifier: GPL-3.0-or-later
import { Texture } from "three";
import { describe, expect, it, vi } from "vitest";
import { loadAtlas } from "../../../src/trees/textures";

describe("tree atlas loading", () => {
  it("returns the loaded texture and reports nothing", async () => {
    const texture = new Texture({ width: 1024, height: 1024 });
    const report = vi.fn();
    const loadAsync = vi.fn(() => Promise.resolve(texture));
    const url = "http://x/textures/trees/conifer.webp";
    expect(await loadAtlas({ loadAsync }, "conifer", url, report)).toBe(texture);
    expect(loadAsync.mock.calls).toEqual([[url]]);
    expect(report.mock.calls).toEqual([]);
  });

  it("reports a failed load with the atlas name and url, and returns an empty texture", async () => {
    const report = vi.fn();
    const loadAsync = vi.fn().mockRejectedValue(new Error("404"));
    const result = await loadAtlas({ loadAsync }, "broadleaf", "http://x/b.webp", report);
    expect(result.image).toBeNull();
    expect(report.mock.calls).toEqual([
      ["Tree atlas broadleaf did not load from http://x/b.webp; the trees stay hidden"],
    ]);
  });
});
