// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "@playwright/test";

test("REQ-001 production build ignores ?scene=1 and keeps its animation loop", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./?scene=1");
  await page.waitForFunction(() => window.__ready === true);
  await expect(page.locator("canvas")).toBeVisible();
  const hooks = await page.evaluate(() => ({
    scene: typeof window.__game?.runScene,
    graphics: typeof window.__game?.graphics,
    mode: window.__game?.mode,
  }));
  expect(hooks).toEqual({ scene: "undefined", graphics: "undefined", mode: "walk" });
  // The animation loop has drawn the world on its own.
  expect(await page.evaluate(() => window.__game?.render.calls)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
