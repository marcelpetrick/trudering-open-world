// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "../helpers/test";

test("REQ-001 REQ-054 production build ignores ?scene=1: animation loop and map stay", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./?scene=1");
  await page.waitForFunction(() => window.__ready === true);
  // The 3D canvas; the minimap has a canvas of its own inside the HUD.
  await expect(page.locator("body > canvas")).toBeVisible();
  // REQ-054: only the scene-test build leaves out the map.
  await expect(page.getByRole("img", { name: /^Map of the streets around you/ })).toBeVisible();
  const hooks = await page.evaluate(() => ({
    scene: typeof window.__game?.runScene,
    graphics: typeof window.__game?.graphics,
    mode: window.__game?.mode,
  }));
  expect(hooks).toEqual({ scene: "undefined", graphics: "undefined", mode: "walk" });
  // The code of the scenes is not in the files either (src/perf/hooks.ts).
  const scripts = await page.evaluate(async () => {
    const sources = [...document.querySelectorAll<HTMLScriptElement>("script[src]")];
    return Promise.all(sources.map(async ({ src }) => (await fetch(src)).text()));
  });
  expect(scripts.join("")).toContain("world-ready");
  expect(scripts.join("")).not.toContain("Open a fresh scene page");
  // The animation loop has drawn the world on its own.
  expect(await page.evaluate(() => window.__game?.render.calls)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
