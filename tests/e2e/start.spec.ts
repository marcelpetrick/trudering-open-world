// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the loading screen says what the game does now, and its bar moves until the first picture.
import { expect, test } from "./helpers/test";
import { open } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";

test("REQ-073 the loading screen names each step and moves until the game is ready", async ({
  page,
}) => {
  await withoutPicture(page);
  await page.addInitScript(() => {
    const seen: { text: string; moving: boolean }[] = [];
    Object.assign(window, { __loading: seen });
    new MutationObserver(() => {
      const status = document.querySelector("#status");
      const text = status?.textContent ?? "";
      if (!text || seen.at(-1)?.text === text) return;
      const running = status?.getAnimations({ subtree: true }) ?? [];
      seen.push({ text, moving: running.some(({ playState }) => playState === "running") });
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await open(page);
  const seen = await page.evaluate(
    () => (window as unknown as { __loading: { text: string; moving: boolean }[] }).__loading,
  );
  expect(seen).toEqual([
    { text: "Loading Turnerschule…", moving: false },
    { text: "Loading the world…", moving: true },
    { text: "Building the houses and the trees…", moving: true },
    { text: "Placing the streets, the people and the cars…", moving: true },
    { text: "Preparing the first picture…", moving: true },
  ]);
  await expect(page.locator("#status")).toBeHidden();
  // The first keys fade in for a moment; after that nothing on the page moves by itself.
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
});
