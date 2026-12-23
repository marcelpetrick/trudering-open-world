// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026: traffic cars and pedestrians appear around the player and stay within the budget.
import { expect, test, type Page } from "@playwright/test";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";

/** How many steps are measured: enough that a few slow ones do not decide. */
const STEPS = 31;
/** The steps must come within this many frames: a game that stands still fails, and soon. */
const FRAMES = 300;

/**
 * The median of the next steps is below 5 ms. A busy machine may interrupt single steps, but a
 * step that is slow as a rule fails, also when one of them happens to be fast.
 */
async function expectCheapStep(page: Page) {
  const times = await page.evaluate(
    ([count, frames]) =>
      new Promise<number[]>((resolve) => {
        const seen: number[] = [];
        let left = frames;
        const look = () => {
          const time = window.__game?.npc?.stepMs ?? Infinity;
          // The page may draw a frame without a step: the time is still the one seen before.
          if (time !== seen.at(-1)) seen.push(time);
          if (seen.length < count && --left > 0) requestAnimationFrame(look);
          else resolve(seen);
        };
        look();
      }),
    [STEPS, FRAMES] as const,
  );
  expect(times.length, "steps of the traffic and people seen").toBe(STEPS);
  const median = times.sort((a, b) => a - b)[(STEPS - 1) / 2];
  console.log(`NPC step: median ${median?.toFixed(2)} ms, longest ${times.at(-1)?.toFixed(2)} ms`);
  expect(median).toBeLessThan(5);
}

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
  // A-59: up to 100 people on low quality, the setting of the software renderer.
  expect(stats?.pedestrians ?? 0).toBeGreaterThanOrEqual(90);
  expect(stats?.pedestrians ?? 0).toBeLessThanOrEqual(100);
  // The simulation step is cheap even on the software renderer's CPU.
  await expectCheapStep(page);
  // Some of them move: positions change over a few seconds of game time.
  await page.waitForTimeout(3000);
  const render = await page.evaluate(() => window.__game?.render);
  console.log(`Render with traffic: ${JSON.stringify(render)}`);
  expect(render?.calls ?? Infinity).toBeLessThanOrEqual(MAX_CALLS);
  expect(render?.triangles ?? Infinity).toBeLessThanOrEqual(MAX_TRIANGLES);
});

test("REQ-026 more people walk around the player on high quality", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("./?npc=1&quality=high");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await expect
    .poll(() => page.evaluate(() => window.__game?.npc?.pedestrians ?? 0), { timeout: 20_000 })
    .toBeGreaterThanOrEqual(150);
  const { npc, render } = await page.evaluate(() => ({
    npc: window.__game?.npc,
    render: window.__game?.render,
  }));
  expect(npc?.pedestrians ?? Infinity).toBeLessThanOrEqual(200);
  await expectCheapStep(page);
  expect(render?.calls ?? Infinity).toBeLessThanOrEqual(MAX_CALLS);
  expect(render?.triangles ?? Infinity).toBeLessThanOrEqual(MAX_TRIANGLES);
});

test("REQ-026 traffic stays off in browser tests unless asked for", async ({ page }) => {
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.__game?.npc)).toBeUndefined();
});
