// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-001: the built page loads, renders the scene and logs no console errors.
import { expect, test } from "@playwright/test";

test("the Turnerschule preview loads the world and reports ready", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30_000 });

  await expect(page.locator("#version")).toHaveText(/^v\d+\.\d+\.\d+$/);
  await expect(page.locator("#credit")).toContainText("Bayerische Vermessungsverwaltung");
  const screenshot = await page.screenshot({ path: testInfo.outputPath("scene.png") });
  await testInfo.attach("scene", { body: screenshot, contentType: "image/png" });
  expect(errors).toEqual([]);
});
