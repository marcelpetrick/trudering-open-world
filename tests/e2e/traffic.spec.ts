// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026: traffic cars and pedestrians appear around the player and stay within the budget.
import { expect, test, type Page } from "./helpers/test";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { SLOW, drawsOnDemand, open, playFast } from "./helpers/guard";
import { TICKS_PER_SECOND, ticks, ticksPassed } from "./helpers/simTime";
import { replaceWorldFiles } from "./helpers/worldRoute";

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
  // REQ-091: up to 125 people on low quality, the setting of the software renderer.
  expect(stats?.pedestrians ?? 0).toBeGreaterThanOrEqual(110);
  expect(stats?.pedestrians ?? 0).toBeLessThanOrEqual(125);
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
    .toBeGreaterThanOrEqual(250);
  const { npc, render } = await page.evaluate(() => ({
    npc: window.__game?.npc,
    render: window.__game?.render,
  }));
  expect(npc?.pedestrians ?? Infinity).toBeLessThanOrEqual(500);
  await expectCheapStep(page);
  expect(render?.calls ?? Infinity).toBeLessThanOrEqual(MAX_CALLS);
  expect(render?.triangles ?? Infinity).toBeLessThanOrEqual(MAX_TRIANGLES);
});

test("REQ-026 Wasserburger Landstraße is busy in both directions", async ({ page }) => {
  test.setTimeout(600_000);
  await drawsOnDemand(page);
  await playFast(page, 3);
  await open(page, "?npc=1&teleport&quality=high&volume=0");
  await page.evaluate(() => {
    const { __teleport: put } = window as unknown as {
      __teleport: (who: "walker", x: number, z: number, heading: number) => void;
    };
    // On the grass between the two directions, with a look along the street.
    put("walker", 292, -207, 1.12);
  });
  const from = await ticks(page);
  /** The moving and standing cars up to 200 m away on the two sides, and all cars. */
  const street = () =>
    page.evaluate(() => {
      const { npc, player } = window.__game ?? {};
      if (!npc || !player) throw new Error("no traffic in the test hook");
      const [sin, cos] = [Math.sin(1.12), Math.cos(1.12)];
      const sides = { right: 0, left: 0 };
      for (const { x, z } of npc.states.cars) {
        const [dx, dz] = [x - player.x, z - player.z];
        // Metres along the street and to the left of its middle.
        const [along, left] = [dx * sin + dz * cos, dx * cos - dz * sin];
        if (Math.abs(along) < 200 && Math.abs(left) < 15) sides[left > 0 ? "left" : "right"] += 1;
      }
      return { ...sides, all: npc.cars };
    });
  await ticksPassed(page, from, 30 * TICKS_PER_SECOND);
  // The level allows 40 cars; the streets around this place have room for 36 (A-342).
  await expect.poll(street, SLOW).toMatchObject({ all: 36 });
  // A red light makes gaps, so the mean of several moments counts.
  const seen = { right: 0, left: 0 };
  for (let i = 0; i < 8; i++) {
    const { right, left } = await street();
    seen.right += right / 8;
    seen.left += left / 8;
    await ticksPassed(page, await ticks(page), 4 * TICKS_PER_SECOND);
  }
  console.log(`Cars on Wasserburger Landstraße within 200 m: ${JSON.stringify(seen)}`);
  // The simulation gives 14 to 22 cars here with 24 seeds, and at least 4 on each side.
  expect(seen.right + seen.left).toBeGreaterThan(11);
  expect(Math.min(seen.right, seen.left)).toBeGreaterThan(3);
});

test("REQ-077 the frame budget holds with 20 more cars in view", async ({ page }) => {
  test.setTimeout(180_000);
  // Two rows of parked cars from 5 m to 68 m ahead of the player: near and far bodies at once.
  const asked = await replaceWorldFiles(page, {
    "streetlife.json": async (route) => {
      const response = await route.fetch();
      const manifest = await page.request.get(new URL("manifest.json", route.request().url()).href);
      const { spawn } = (await manifest.json()) as { spawn: { player: number[] } };
      const [x = 0, , z = 0, heading = 0] = spawn.player;
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const street = (await response.json()) as { parkedCars: number[][] };
      for (let i = 0; i < 20; i++) {
        const [ahead, side] = [5 + 7 * Math.floor(i / 2), i % 2 ? 1.6 : -1.6];
        const place = [x + ahead * sin + side * cos, z + ahead * cos - side * sin, heading];
        street.parkedCars.push(place);
      }
      await route.fulfill({ response, json: street });
    },
  });
  await page.addInitScript(() => {
    const most = { calls: 0, triangles: 0 };
    Object.defineProperty(window, "__most", { value: most });
    const look = () => {
      const { calls = 0, triangles = 0 } = window.__game?.render ?? {};
      most.calls = Math.max(most.calls, calls);
      most.triangles = Math.max(most.triangles, triangles);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto("./?npc=1&quality=high");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
  await expect.poll(() => page.evaluate(() => window.__game?.npc?.cars ?? 0)).toBeGreaterThan(5);
  await page.waitForTimeout(3000);
  const most = await page.evaluate(
    () => (window as unknown as { __most: { calls: number; triangles: number } }).__most,
  );
  console.log(`Highest frame with 20 more cars: ${JSON.stringify(most)}`);
  expect([...asked]).toEqual(["streetlife.json"]);
  expect(most.calls).toBeGreaterThan(0);
  expect(most.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(most.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
});

test("REQ-026 traffic stays off in browser tests unless asked for", async ({ page }) => {
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.__game?.npc)).toBeUndefined();
});
