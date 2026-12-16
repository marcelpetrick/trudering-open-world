// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-030: holding R repairs the car, 10 % health per second, for free.
// REQ-029: the HUD shows the frames per second of the real animation frames.
import { expect, test, type Page } from "@playwright/test";

/** A free 7 m run up to a real trunk of the slice (tree at x -84.5, z -94.9), facing +z. */
const START = { x: -84.5, z: -101.9, heading: 0 };

const health = (page: Page) => page.evaluate(() => window.__game?.car.health ?? NaN);

test("the HUD shows frames per second that change over time", async ({ page }) => {
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30_000 });
  const label = page.locator("#fps");
  await expect(label).toHaveText(/^\d+ fps · \d+\.\d ms$/, { timeout: 15_000 });
  const first = await page.evaluate(() => window.__game?.fps);
  expect(first?.fps).toBeGreaterThan(0);
  // A new reading arrives every 0.5 s of real frames.
  await expect
    .poll(() => page.evaluate(() => window.__game?.fps), { timeout: 15_000 })
    .not.toEqual(first);
});

test("holding R repairs a crashed car by 10 % per second and stops at 100 %", async ({ page }) => {
  // The crash and the repair wait for health values, not for wall time.
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: {
        ...manifest,
        spawn: {
          player: [START.x, 0, START.z - 4, START.heading],
          car: [START.x, 0, START.z, START.heading],
        },
      },
    });
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30_000 });
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Car · 0 km/h");
  await expect(page.locator("#controls")).toContainText("R repair");

  // Drive into the trunk once: 10 % off.
  await page.keyboard.down("KeyW");
  await expect.poll(() => health(page), { timeout: 30_000, intervals: [10] }).toBe(90);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("Space");
  await expect
    .poll(() => page.evaluate(() => window.__game?.car.speed), { timeout: 10_000 })
    .toBe(0);
  await page.keyboard.up("Space");
  expect(await health(page)).toBe(90);

  // Hold R: the health climbs one point at a time and the HUD says so.
  await page.keyboard.down("KeyR");
  await expect(page.locator("#mode")).toContainText("Repairing");
  const seen = new Set<number>();
  await expect
    .poll(
      async () => {
        const value = await health(page);
        seen.add(value);
        return value;
      },
      { timeout: 30_000, intervals: [20] },
    )
    .toBe(100);
  await page.keyboard.up("KeyR");
  await expect(page.locator("#mode")).not.toContainText("Repairing");
  // Steps of one point between 90 and 100, never past 100.
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(90);
  expect(Math.max(...seen)).toBe(100);
  expect([...seen].every((value) => Number.isInteger(value))).toBe(true);
  expect(seen.size).toBeGreaterThan(3);
  await expect(page.locator("#car-health")).toHaveAttribute("aria-valuenow", "100");
  expect(errors).toEqual([]);
});
