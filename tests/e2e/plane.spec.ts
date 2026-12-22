// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: V starts a toy airplane. It climbs, flies, never goes through the ground, a tree or a
// house, shows on the map, and lands the player near the point below it.
import { expect, test, type Page } from "@playwright/test";
import { ticks, ticksPassed } from "./helpers/simTime";

const plane = (page: Page) =>
  page.evaluate(() => {
    const now = window.__game?.plane;
    if (!now) throw new Error("no airplane in the air");
    return { ...now };
  });

const player = (page: Page) =>
  page.evaluate(() => {
    const { x, z } = window.__game?.player ?? { x: NaN, z: NaN };
    return { x, z };
  });

test("REQ-057 the airplane takes off, stays above the ground and lands the player", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const start = await player(page);

  await page.keyboard.press("KeyV");
  await expect(page.locator("#controls")).toHaveText(
    "WASD fly · Shift faster · drag to look · Space up · C down · V land · H help",
  );
  await ticksPassed(page, await ticks(page), 180);
  const up = await plane(page);
  expect(up.visible).toBe(true);
  expect(up.y - up.groundY).toBeGreaterThan(8);

  // Two seconds ahead: the airplane moves, the player waits.
  await page.keyboard.down("KeyW");
  await ticksPassed(page, await ticks(page), 120);
  const ahead = await plane(page);
  expect(Math.hypot(ahead.x - up.x, ahead.z - up.z)).toBeGreaterThan(5);
  expect(await player(page)).toEqual(start);

  // Down into the ground at full speed: the middle of the ball stays its radius above it.
  await page.keyboard.down("KeyC");
  await page.keyboard.down("ShiftLeft");
  for (let i = 0; i < 6; i++) {
    await ticksPassed(page, await ticks(page), 45);
    const low = await plane(page);
    expect(low.y - low.groundY).toBeGreaterThan(1);
  }
  for (const key of ["ShiftLeft", "KeyC", "KeyW"]) await page.keyboard.up(key);

  const over = await plane(page);
  await page.keyboard.press("KeyV");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("walk");
  expect(await page.evaluate(() => window.__game?.plane === undefined)).toBe(true);
  const landed = await player(page);
  // It may roll on for a few frames between the reading and the key.
  expect(Math.hypot(landed.x - over.x, landed.z - over.z)).toBeLessThan(65);
  expect(Math.hypot(landed.x - start.x, landed.z - start.z)).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});
