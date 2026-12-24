// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-070: the crows of the sports ground in the built game: E throws peanuts, the crows come down
// and eat them, and a car scares them up. The waits count game ticks, never wall-clock time.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { place } from "./helpers/house";
import { drawnNow } from "./helpers/simTime";

/** The page changes once per frame, and a loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 90_000 });

test.setTimeout(400_000);

/** The middle of the northern turf pitch (tests/unit/crows/flock.real.test.ts). */
const PITCH = { x: -2160, z: -378 };

async function load(page: Page, search = "") {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.text().includes("do not load"))
      problems.push(message.text());
  });
  await page.goto(`./?teleport&volume=0${search}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return problems;
}
const hint = (page: Page) => page.locator("#door-hint");
const crows = (page: Page) =>
  page.evaluate(() => {
    const state = window.__game?.crows;
    return state && { ...state, birds: [...state.birds] };
  });
async function toPitch(page: Page) {
  await place(page, PITCH.x, PITCH.z, 0);
  await expect.poll(async () => (await crows(page))?.shown).toBe(true);
}

test("REQ-070 E throws peanuts on the sports ground, and the crows come and eat them", async ({
  page,
}) => {
  const problems = await load(page);
  await drawnNow(page);
  expect(await crows(page)).toBeUndefined();
  await expect(hint(page)).toBeHidden();

  await toPitch(page);
  await expect(hint(page)).toHaveText("Press E to feed the crows");
  const before = await crows(page);
  expect(before).toMatchObject({ feeds: true, throws: 0, fed: 0, eaten: 0, trust: 0 });
  expect(before?.birds).toHaveLength(26);

  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await crows(page))?.throws).toBe(1);
  await expect.poll(async () => (await crows(page))?.eaten).toBeGreaterThan(2);
  const after = await crows(page);
  expect(after).toMatchObject({ throws: 1, fed: 1 });
  expect(after?.trust).toBeGreaterThan(0);
  expect(after?.calls).toBeGreaterThan(0);

  // Far away there are no crows, and no hint. They remember the player.
  await place(page, 0, 0, 0);
  await expect.poll(async () => (await crows(page))?.shown).toBe(false);
  await expect(hint(page)).toBeHidden();
  expect(await crows(page)).toMatchObject({ feeds: false, level: 0 });
  await toPitch(page);
  expect(await crows(page)).toMatchObject({ fed: 1, trust: after?.trust });
  expect(problems).toEqual([]);
});

test("REQ-070 a car on the pitch scares the crows up", async ({ page }) => {
  const problems = await load(page);
  await toPitch(page);
  const old = (await crows(page))?.frights ?? 0;
  await page.evaluate(() => {
    const { __teleport } = window as unknown as {
      __teleport: (who: string, x: number, z: number, heading: number, speed: number) => void;
    };
    const bird = window.__game?.crows?.birds.find(({ mode }) => mode === "ground");
    if (!bird) throw new Error("no crow on the grass");
    __teleport("car", bird.x - 8, bird.z, Math.PI / 2, 12);
  });
  await expect.poll(async () => (await crows(page))?.frights).toBeGreaterThan(old);
  expect(problems).toEqual([]);
});
