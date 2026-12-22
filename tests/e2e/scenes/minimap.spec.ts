// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "@playwright/test";
import { captureSceneFailure, openScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

test("REQ-054 scene mode has no map, so the reference pictures stay as they are", async ({
  page,
}) => {
  await openScene(page);
  await expect(page.locator("canvas")).toHaveCount(1);
  await page.keyboard.press("KeyN");
  await expect(page.locator("canvas")).toHaveCount(1);
  expect(await page.evaluate(() => window.__minimap)).toBeUndefined();
});
