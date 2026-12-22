// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the scene pictures show no errand, no shop sign and no marker.
import { expect, test } from "@playwright/test";
import { openScene } from "../helpers/scene";

test("REQ-050 scene mode has no missions", async ({ page }) => {
  await openScene(page);
  expect(
    await page.evaluate(() => {
      const { missions, car } = window.__game ?? {};
      return { missions, colour: car?.colour, parts: document.querySelectorAll("#mission").length };
    }),
  ).toEqual({ missions: undefined, colour: 0xb8142c, parts: 0 });
});
