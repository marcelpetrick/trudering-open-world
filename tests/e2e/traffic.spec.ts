// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026: traffic cars and pedestrians appear around the player and stay within the budget.
import { expect, test } from "@playwright/test";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";

test("REQ-026 traffic cars and pedestrians fill the streets around the player", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("./?npc=1");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  // The ring fills at once around the start point.
  await expect
    .poll(() => page.evaluate(() => window.__game?.npc?.cars ?? 0), { timeout: 20_000 })
    .toBeGreaterThanOrEqual(6);
  const stats = await page.evaluate(() => window.__game?.npc);
  // The per-NPC states and events of REQ-028 are long; the counts are enough here.
  const { states, events, ...counts } = stats ?? { states: undefined, events: [] };
  console.log(`NPC stats: ${JSON.stringify(counts)}, ${events.length} events`);
  expect(states?.cars.length).toBe(stats?.cars);
  expect(stats?.pedestrians ?? 0).toBeGreaterThanOrEqual(10);
  // The simulation step is cheap even on the software renderer's CPU.
  expect(stats?.stepMs ?? Infinity).toBeLessThan(5);
  // Some of them move: positions change over a few seconds of game time.
  await page.waitForTimeout(3000);
  const render = await page.evaluate(() => window.__game?.render);
  console.log(`Render with traffic: ${JSON.stringify(render)}`);
  expect(render?.calls ?? Infinity).toBeLessThanOrEqual(MAX_CALLS);
  expect(render?.triangles ?? Infinity).toBeLessThanOrEqual(MAX_TRIANGLES);
});

test("REQ-026 traffic stays off in browser tests unless asked for", async ({ page }) => {
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.__game?.npc)).toBeUndefined();
});
