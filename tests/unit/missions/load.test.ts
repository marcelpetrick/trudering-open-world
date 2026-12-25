// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: missing or broken shops.json means a game without missions.
import { describe, expect, it, vi } from "vitest";
import { loadShops } from "../../../src/missions/load";

const MANIFEST = new URL("https://example.org/world/manifest.json");
const FILES = { shops: "shops.json" };

const answer = (body: string) => vi.fn(() => Promise.resolve(new Response(body)));

describe("loadShops", () => {
  it("fetches the file beside the manifest and checks it", async () => {
    const warn = vi.fn();
    const fetched = answer(JSON.stringify({ format: 1, places: [] }));
    expect(await loadShops(FILES, MANIFEST, fetched, warn)).toEqual([]);
    expect(fetched).toHaveBeenCalledExactlyOnceWith(
      new URL("https://example.org/world/shops.json"),
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it("asks for nothing when the world has no such file", async () => {
    const warn = vi.fn();
    const fetched = answer("");
    expect(await loadShops({}, MANIFEST, fetched, warn)).toEqual([]);
    expect(fetched).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns and gives no places for text that is no JSON, a missing file and a wrong name", async () => {
    const warn = vi.fn();
    expect(await loadShops(FILES, MANIFEST, answer("<html>"), warn)).toEqual([]);
    const gone = () => Promise.reject(new Error("HTTP 404"));
    expect(await loadShops(FILES, MANIFEST, gone, warn)).toEqual([]);
    expect(warn).toHaveBeenLastCalledWith("Missions are off: HTTP 404");
    expect(await loadShops({ shops: "http://" }, MANIFEST, answer(""), warn)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(3);
  });
});
