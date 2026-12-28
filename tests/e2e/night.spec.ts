// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: day and night in the built game. Until the night is complete, only `?time` in the address
// opens it and its row in the options.
import { expect, test, type Page } from "./helpers/test";
import { draws, drawsOnDemand, goesOn, graphics, open, SLOW } from "./helpers/guard";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";

test.describe.configure({ timeout: 600_000 });
// Without a graphics card the size of the picture decides how long all of this takes.
test.use({ viewport: { width: 480, height: 270 } });

test.beforeEach(({ page }) => drawsOnDemand(page));

const STORED = "trudering-open-world.time-of-day";
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), STORED);
const options = (page: Page) => page.getByRole("dialog", { name: "Options" });
const times = (page: Page) => options(page).getByRole("group", { name: "Time of day" });

/**
 * The mean brightness (0 to 255) of the upper and of the lower half, without the boxes of the page,
 * and the share of the upper half that is far brighter than its mean: stars and the moon.
 */
async function brightness(page: Page) {
  await draws(page, true);
  await goesOn(page, 2);
  const png = await page.screenshot({
    style: "body > :not(canvas) { visibility: hidden !important; }",
    ...SLOW,
  });
  await draws(page, false);
  return page.evaluate(async (base64) => {
    const answer = await fetch(`data:image/png;base64,${base64}`);
    const image = await createImageBitmap(await answer.blob());
    const whole = new OffscreenCanvas(image.width, image.height / 2).getContext("2d");
    if (!whole) throw new Error("no 2D context");
    whole.drawImage(image, 0, 0);
    const sky = whole.getImageData(0, 0, image.width, image.height / 2).data;
    const greys = Array.from({ length: sky.length / 4 }, (_, i) => sky[4 * i + 1] ?? 0);
    const middle = greys.toSorted((a, b) => a - b)[greys.length >> 1] ?? 0;
    const sparks = greys.filter((grey) => grey > middle + 60).length / greys.length;
    const context = new OffscreenCanvas(1, 2).getContext("2d");
    if (!context) throw new Error("no 2D context");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, 1, 2);
    const { data } = context.getImageData(0, 0, 1, 2);
    const mean = (at: number) =>
      ((data[at] ?? NaN) + (data[at + 1] ?? NaN) + (data[at + 2] ?? NaN)) / 3;
    return { upper: mean(0), lower: mean(4), sparks };
  }, png.toString("base64"));
}
const cost = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game) throw new Error("window.__game is not set");
    return { ...game.render, programs: game.shaderPrograms };
  });

/** Drags the view as far up as it goes, to the open sky over the school yard. */
async function lookUp(page: Page) {
  await page.mouse.move(240, 60);
  await page.mouse.down();
  await page.mouse.move(240, 250, { steps: 12 });
  await page.mouse.up();
}

async function choose(page: Page, name: "Day" | "Night") {
  await page.keyboard.press("KeyO");
  // The words of the choice lie over its button.
  await times(page).getByText(name, { exact: true }).click(SLOW);
  await expect(times(page).getByRole("radio", { name })).toBeChecked();
  await page.keyboard.press("KeyO");
  await expect(options(page)).toBeHidden(SLOW);
}

test("REQ-075 the address starts the night, the options switch it, and the choice stays", async ({
  page,
}) => {
  await open(page, "?time=night&volume=0");
  // The address counts for this visit only.
  expect(await stored(page)).toBeNull();
  const night = await brightness(page);
  const dark = await cost(page);
  expect(dark.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(dark.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);

  await page.keyboard.press("KeyO");
  await expect(times(page).getByRole("radio", { name: "Night" })).toBeChecked(SLOW);
  await page.keyboard.press("KeyO");
  await choose(page, "Day");
  const day = await brightness(page);
  expect(await stored(page)).toBe("day");
  // Dark, but the player still sees the street.
  expect(day.upper).toBeGreaterThan(1.8 * night.upper);
  expect(day.lower).toBeGreaterThan(1.8 * night.lower);
  expect(night.lower).toBeGreaterThan(18);
  // The sky of the night has two shaders, the dome and the stars; nothing else is built again.
  expect((await cost(page)).programs).toBeLessThanOrEqual(dark.programs + 1);

  await choose(page, "Night");
  await expect.poll(() => stored(page)).toBe("night");
  const again = await brightness(page);
  expect(Math.abs(again.upper - night.upper)).toBeLessThan(8);
  expect(Math.abs(again.lower - night.lower)).toBeLessThan(8);

  await open(page, "?time&volume=0");
  expect(Math.abs((await brightness(page)).upper - night.upper)).toBeLessThan(8);
  // Without the address the night stays closed, whatever is stored.
  await open(page, "?volume=0");
  expect((await brightness(page)).upper).toBeGreaterThan(1.8 * night.upper);
  await page.keyboard.press("KeyO");
  await expect(options(page)).toBeVisible(SLOW);
  await expect(times(page)).toHaveCount(0);
});

test("REQ-075, REQ-080 the night comes back after a lost picture", async ({ page }) => {
  await open(page, "?time=night&volume=0&quality=high");
  await lookUp(page);
  const before = await brightness(page);
  console.log(`Night sky: ${JSON.stringify(before)}`);
  // Stars and the moon stand in the picture: the plain dark haze has none of them.
  expect(before.sparks).toBeGreaterThan(0.0002);
  await graphics(page, "lose");
  await expect(page.getByRole("alert")).toContainText("took the picture away", SLOW);
  await graphics(page, "restore");
  await expect(page.getByRole("alert")).toBeHidden(SLOW);
  const after = await brightness(page);
  expect(Math.abs(after.upper - before.upper)).toBeLessThan(8);
  expect(Math.abs(after.lower - before.lower)).toBeLessThan(8);
  expect(after.sparks).toBeGreaterThan(0.5 * before.sparks);
});

test("REQ-080 without the file of the stars the night has the moon alone", async ({
  page,
  missing,
}) => {
  missing.push("stars");
  await page.route("**/stars/stars.bin", (route) => route.abort());
  await open(page, "?time=night&volume=0");
  expect((await brightness(page)).upper).toBeLessThan(70);
});
