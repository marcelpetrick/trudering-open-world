// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-015: on a desktop with a mouse the touch controls stay hidden; keys and mouse work as before.
import { expect, test } from "@playwright/test";

test("a desktop with a mouse shows no touch controls and keeps the key help", async ({ page }) => {
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const touch = () => page.evaluate(() => window.__game?.touch.shown);
  expect(await touch()).toBe(false);
  await expect(page.locator(".touch-controls")).toBeHidden();
  await expect(page.locator("#controls")).toHaveText(
    "WASD walk · Shift run · drag to look · F car · G vehicles · J pogo · P picnic · V fly · M map · H help",
  );

  // A mouse drag still turns the walk camera, and V still toggles the fly camera.
  const yaw = await page.evaluate(() => window.__game?.orbit.yaw ?? NaN);
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(740, 360);
  await page.mouse.up();
  await expect
    .poll(() => page.evaluate(() => window.__game?.orbit.yaw ?? NaN))
    .toBeCloseTo(yaw - 0.5, 6);
  await page.keyboard.press("KeyV");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("fly");
  expect(await touch()).toBe(false);
  await expect(page.locator(".touch-controls")).toBeHidden();
});
