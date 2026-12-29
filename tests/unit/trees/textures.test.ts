// SPDX-License-Identifier: GPL-3.0-or-later
import { Texture, TextureLoader } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { treeDetail } from "../../../src/trees/detail";
import { loadAtlas, loadTreeTextures } from "../../../src/trees/textures";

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

describe("the pictures of the trees (REQ-045, REQ-079)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ["high", treeDetail],
    ["low", undefined],
  ] as const)(
    "loads both atlases beside the page, and the relief on high only (%s)",
    async (quality, detail) => {
      vi.stubGlobal("document", { baseURI: "http://localhost/game/" });
      const asked = new Map<string, Texture>();
      vi.spyOn(TextureLoader.prototype, "loadAsync").mockImplementation((url) => {
        const texture = new Texture<HTMLImageElement>();
        asked.set(url, texture);
        return Promise.resolve(texture);
      });
      const warn = vi.fn();
      const textures = await loadTreeTextures(warn, quality);
      expect([...asked.keys()]).toEqual([
        "http://localhost/game/textures/trees/broadleaf.webp",
        "http://localhost/game/textures/trees/conifer.webp",
      ]);
      expect(textures.broadleaf).toBe(
        asked.get("http://localhost/game/textures/trees/broadleaf.webp"),
      );
      expect(textures.conifer).toBe(asked.get("http://localhost/game/textures/trees/conifer.webp"));
      expect(textures.detail).toBe(detail);
      expect(warn).not.toHaveBeenCalled();
    },
  );
});
