// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: blades of grass and flowers near the player on the lawns of the built game, also after the
// graphics card has taken the picture away (REQ-080).
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { draws, drawsOnDemand, goesOn, graphics, SLOW } from "./helpers/guard";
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

/**
 * How rough the lower half of the picture is, without the boxes of the page: the mean step in
 * brightness (0 to 255) from one point to the next. Blades of grass make it rough, the bare photo of
 * the ground is smooth.
 */
async function roughness(page: Page) {
  await draws(page, true);
  await goesOn(page, 2);
  const png = await page.screenshot({
    style:
      "body > :not(canvas) { visibility: hidden !important; } * { transition: none !important; }",
    ...SLOW,
  });
  await draws(page, false);
  return page.evaluate(async (base64) => {
    const answer = await fetch(`data:image/png;base64,${base64}`);
    const image = await createImageBitmap(await answer.blob());
    const { width, height } = image;
    const context = new OffscreenCanvas(width, height).getContext("2d");
    if (!context) throw new Error("no 2D context");
    context.drawImage(image, 0, 0);
    const top = Math.floor(height / 2);
    const { data } = context.getImageData(0, top, width, height - top);
    const grey = (at: number) => ((data[at] ?? 0) + (data[at + 1] ?? 0) + (data[at + 2] ?? 0)) / 3;
    let sum = 0;
    for (let at = 0; at < data.length - 4; at += 4) sum += Math.abs(grey(at + 4) - grey(at));
    return sum / (data.length / 4);
  }, png.toString("base64"));
}

test("REQ-079, REQ-080 the grass is there again at once after a lost graphics card", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await page.setViewportSize({ width: 480, height: 270 });
  await drawsOnDemand(page);
  await open(page, "high");
  await walkTo(page, FIELD);
  await expect.poll(async () => (await state(page)).grass, SLOW).toBeGreaterThan(1500);
  await goesOn(page, 20);
  const before = await roughness(page);
  await graphics(page, "lose");
  await expect(page.getByRole("alert")).toBeVisible(SLOW);
  await graphics(page, "restore");
  await expect(page.getByRole("alert")).toBeHidden(SLOW);
  await goesOn(page, 3);
  const after = await roughness(page);
  // It was 1.00 on 2026-12-29, and 0.73 with only a part of the grass on the new card.
  expect(after / before, `${before} before, ${after} after`).toBeGreaterThan(0.9);
});
