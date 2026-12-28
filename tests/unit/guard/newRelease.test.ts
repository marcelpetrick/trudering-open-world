// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: a part that does not load may belong to a newer release; then the player hears it once.
import { describe, expect, it, vi } from "vitest";
import { AGAIN, createReleaseCheck } from "../../../src/guard/newRelease";
import { fakePage } from "./fakePage";
import { wordsOf } from "../text/lines";

const NEW_RELEASE = "There is a new version of the game. Load the page again.";

const html = (script: string) => `<script type="module" crossorigin src="${script}"></script>`;
const OWN = "./assets/index-ON9k_J-R.js";
const NEWER = "./assets/index-Zz81bq0x.js";

function setup(answer: () => Promise<Partial<Response>>, own = OWN) {
  const { page, pass } = fakePage();
  const fetch = vi.fn(answer);
  // The first one is that of a browser extension.
  const scripts = ["moz-extension://1/helper.js", own];
  const querySelectorAll = vi.fn(() =>
    scripts.map((src) => ({ src: new URL(src, "https://example.org/game/").href })),
  );
  const location = { href: "https://example.org/game/?car=tank" };
  const check = createReleaseCheck({
    ...page,
    fetch,
    location,
    document: { querySelectorAll },
  } as unknown as Window);
  const show = vi.fn();
  return { ...check, fetch, pass, querySelectorAll, show };
}
const page = (script: string) => () =>
  Promise.resolve({ text: () => Promise.resolve(html(script)) });

describe("REQ-080 the hint about a newer release", () => {
  it("asks the server for the page, not the browser, and shows the hint once", async () => {
    const { check, fetch, pass, querySelectorAll, show, tell } = setup(page(NEWER));
    tell(show);
    expect(show).not.toHaveBeenCalled();
    await Promise.all([check(), check()]);
    pass(AGAIN);
    await check();
    expect(fetch.mock.calls).toEqual([
      ["https://example.org/game/?car=tank", { cache: "no-store" }],
    ]);
    expect(querySelectorAll).toHaveBeenCalledWith("script[src]");
    expect(wordsOf(show)).toEqual([[NEW_RELEASE]]);
  });

  it("waits until the game can show it", async () => {
    const { check, show, tell } = setup(page(NEWER));
    await check();
    tell(show);
    tell(show);
    expect(wordsOf(show)).toEqual([[NEW_RELEASE]]);
  });

  it.each([
    ["the same release", page(OWN), OWN],
    ["a page of the network and not of the game", page("./login.js"), OWN],
    ["the development server", page("/src/main.ts"), "/src/main.ts"],
    ["no connection", () => Promise.reject(new Error("offline")), OWN],
  ])(
    "says nothing for %s, and asks again a minute later at the earliest",
    async (_, answer, own) => {
      const { check, fetch, pass, show, tell } = setup(answer, own);
      tell(show);
      await check();
      pass(AGAIN - 1);
      await check();
      expect(fetch).toHaveBeenCalledTimes(1);
      pass(1);
      await check();
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(show).not.toHaveBeenCalled();
      expect(AGAIN).toBe(60_000);
    },
  );
});
