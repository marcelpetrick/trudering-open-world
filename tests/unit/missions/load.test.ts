// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: missing or broken shops.json means a game without missions.
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadShops } from "../../../src/missions/load";

const MANIFEST = new URL("https://example.org/world/manifest.json");
const FILES = { shops: "shops.json" };

function answer(body: string, status = 200) {
  const fetched = vi.fn(() => Promise.resolve(new Response(body, { status })));
  vi.stubGlobal("fetch", fetched);
  return fetched;
}
afterEach(() => vi.unstubAllGlobals());

describe("loadShops", () => {
  it("fetches the file beside the manifest and checks it", async () => {
    const warn = vi.fn();
    const fetched = answer(JSON.stringify({ format: 1, places: [] }));
    expect(await loadShops(FILES, MANIFEST, warn)).toEqual([]);
    expect(fetched).toHaveBeenCalledExactlyOnceWith(
      new URL("https://example.org/world/shops.json"),
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it("asks for nothing when the world has no such file", async () => {
    const warn = vi.fn();
    const fetched = answer("");
    expect(await loadShops({}, MANIFEST, warn)).toEqual([]);
    expect(fetched).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns and gives no places for a missing file, for text that is no JSON and offline", async () => {
    const warn = vi.fn();
    answer("Not found", 404);
    expect(await loadShops(FILES, MANIFEST, warn)).toEqual([]);
    expect(warn).toHaveBeenLastCalledWith("Missions are off: HTTP 404 for /world/shops.json");
    answer("<html>");
    expect(await loadShops(FILES, MANIFEST, warn)).toEqual([]);
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    expect(await loadShops(FILES, MANIFEST, warn)).toEqual([]);
    expect(warn).toHaveBeenLastCalledWith("Missions are off: offline");
    expect(await loadShops({ shops: "http://" }, MANIFEST, warn)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(4);
  });
});
