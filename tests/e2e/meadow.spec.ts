// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: blades of grass and flowers near the player on the lawns of the built game.
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import type { Pose } from "./helpers/police";
import { expect, test, type Page } from "./helpers/test";

/** The field in the east, far from all houses. */
const FIELD: Pose = { x: 276, z: -318, heading: 0.6 };
/** The middle of a wide street that looks along it. */
const STREET: Pose = { x: 101.8, z: -761.5, heading: 1.3118 };

const state = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    return {
      grass: view.grass ?? 0,
      loading: view.loading,
      programs: view.shaderPrograms,
      ...{ calls: view.render.calls, triangles: view.render.triangles },
    };
  });

/** Puts the walker there, with the camera behind them. */
const walkTo = (page: Page, { x, z, heading }: Pose) =>
  page.evaluate(
    (at) => {
      const { __teleport: put } = window as unknown as {
        __teleport: (who: "walker", x: number, z: number, heading: number) => void;
      };
      put("walker", ...at);
    },
    [x, z, heading] as const,
  );

async function open(page: Page, quality: "high" | "low") {
  const [workers, errors]: [string[], string[]] = [[], []];
  page.on("worker", (worker) => workers.push(worker.url()));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`./?teleport&npc=0&volume=0&quality=${quality}`);
  await page.waitForFunction(() => window.__ready === true, undefined, { timeout: 120_000 });
  await expect.poll(async () => (await state(page)).loading, { timeout: 120_000 }).toBe(0);
  return { readsLawns: () => workers.some((url) => url.includes("lawnWorker")), errors };
}

test("REQ-079 grass grows around the player on a field and not on a street", async ({ page }) => {
  test.setTimeout(400_000);
  const { readsLawns, errors } = await open(page, "high");
  expect(readsLawns()).toBe(true);
  const { programs } = await state(page);
  await walkTo(page, FIELD);
  await expect
    .poll(async () => (await state(page)).grass, { timeout: 120_000 })
    .toBeGreaterThan(1500);
  const field = await state(page);
  // Its shader was ready before, so the first lawn does not stop the game.
  expect(field.programs).toBe(programs);
  expect(field.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(field.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  await walkTo(page, STREET);
  await expect
    .poll(async () => (await state(page)).grass, { timeout: 120_000 })
    .toBeLessThan(field.grass / 2);
  expect(errors).toEqual([]);
});

test("REQ-079 low quality reads no map of the lawns and has no blades", async ({ page }) => {
  test.setTimeout(400_000);
  const { readsLawns, errors } = await open(page, "low");
  await walkTo(page, FIELD);
  expect((await state(page)).grass).toBe(0);
  expect(readsLawns()).toBe(false);
  expect(errors).toEqual([]);
});
