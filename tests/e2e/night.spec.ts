// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: day and night in the built game: the address, the options, by key and by finger.
import { expect, test, type Page } from "./helpers/test";
import { draws, drawsOnDemand, goesOn, graphics, open, SLOW } from "./helpers/guard";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";

test.describe.configure({ timeout: 600_000 });
// Without a graphics card the size of the picture decides how long all of this takes.
test.use({ viewport: { width: 480, height: 270 } });

test.beforeEach(({ page }) => drawsOnDemand(page));

/** A fixed view in the schoolyard, more than 100 m from the next street lamp: only the moon shines. */
const DARK = "view=-20,15.6,50,0,16.6,50&volume=0";

const STORED = "trudering-open-world.time-of-day";
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), STORED);
const options = (page: Page) => page.getByRole("dialog", { name: "Options" });
const times = (page: Page) => options(page).getByRole("group", { name: "Time of day" });

/**
 * The mean brightness (0 to 255) of the upper and of the lower half, without the boxes of the page,
 * how many points stand out in the open sky after `lookUp`: the stars. The moon is then near the
 * middle, and only its points are so bright there.
 */
async function brightness(page: Page) {
  await draws(page, true);
  await goesOn(page, 2);
  const png = await page.screenshot({
    // The line with the keys shows itself again below a hidden parent, right over the moon.
    style: "body > :not(canvas), body > :not(canvas) * { visibility: hidden !important; }",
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
    /** The green of all points of a box. It stands for the brightness. */
    const greens = (...box: [x: number, y: number, width: number, height: number]) =>
      context.getImageData(...box).data.filter((_, i) => i % 4 === 1);
    const mean = (values: Uint8ClampedArray) => values.reduce((a, b) => a + b, 0) / values.length;
    // Between the lamp, the leaves in the wind and the moon: a lit leaf would count as a star.
    const sky = greens(95, 38, 105, 82);
    const middle = sky.toSorted()[sky.length >> 1] ?? 0;
    return {
      upper: mean(greens(0, 0, width, height / 2)),
      lower: mean(greens(0, height / 2, width, height / 2)),
      stars: sky.filter((green) => green > middle + 30).length,
      moon: greens(width / 2 - 30, height / 2 - 30, 60, 60).filter((green) => green > 180).length,
    };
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
  await expect(async () => {
    await page.mouse.move(240, 250);
    await page.mouse.down();
    await page.mouse.move(240, 20, { steps: 12 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.__game?.orbit.pitch)).toBeLessThan(-0.7);
  }).toPass(SLOW);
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
  await open(page, `?time=night&${DARK}`);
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
  console.log(`Brightness: ${JSON.stringify({ day, night })}`);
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

  // The next visit starts as this one ended.
  await open(page, `?${DARK}`);
  expect(Math.abs((await brightness(page)).upper - night.upper)).toBeLessThan(8);
  await page.keyboard.press("KeyO");
  await expect(times(page).getByRole("radio", { name: "Night" })).toBeChecked(SLOW);
});

test("REQ-075, REQ-080 the day stays when the night does not load, and the options say so", async ({
  page,
  missing,
}) => {
  missing.push("The night");
  // The part of the game with the night. The rooms have a file of the same name.
  await page.route("**/assets/open-*.js", async (route) => {
    const response = await route.fetch();
    if ((await response.text()).includes("night sky")) await route.abort();
    else await route.fulfill({ response });
  });
  await open(page);
  await page.keyboard.press("KeyO");
  const day = times(page).getByRole("radio", { name: "Day" });
  await expect(day).toBeChecked(SLOW);
  await times(page).getByText("Night", { exact: true }).click(SLOW);
  await expect(times(page).getByRole("status")).toHaveText(
    "The night did not load, so it stays day. Check the connection and choose it again.",
    SLOW,
  );
  await expect(day).toBeChecked();
  expect(await stored(page)).toBeNull();
});

test.describe("with a finger", () => {
  test.use({ viewport: { width: 360, height: 553 }, hasTouch: true, isMobile: true });

  test("REQ-075 the player chooses the night in the options, and it holds", async ({ page }) => {
    await open(page);
    await page.locator(".touch-settings summary").tap(SLOW);
    await page.getByRole("button", { name: "Game options", exact: true }).tap(SLOW);
    await expect(times(page).getByRole("radio", { name: "Day" })).toBeChecked(SLOW);
    await times(page).getByText("Night", { exact: true }).tap(SLOW);
    await expect(times(page).getByRole("radio", { name: "Night" })).toBeChecked();
    await expect.poll(() => stored(page), SLOW).toBe("night");
    await expect(times(page).getByRole("status")).toHaveText("");
  });
});

test("REQ-075, REQ-080 the night comes back after a lost picture", async ({ page }) => {
  await open(page, "?time=night&volume=0&quality=high");
  await lookUp(page);
  const before = await brightness(page);
  console.log(`Night sky: ${JSON.stringify(before)}`);
  // The plain dark haze has no stars.
  expect(before.stars).toBeGreaterThanOrEqual(3);
  await graphics(page, "lose");
  await expect(page.getByRole("alert")).toContainText("took the picture away", SLOW);
  await graphics(page, "restore");
  await expect(page.getByRole("alert")).toBeHidden(SLOW);
  const after = await brightness(page);
  expect(Math.abs(after.upper - before.upper)).toBeLessThan(8);
  expect(Math.abs(after.lower - before.lower)).toBeLessThan(8);
  expect(after.stars).toBeGreaterThanOrEqual(3);
});

test("REQ-080 without the file of the stars the night has the moon alone", async ({
  page,
  missing,
}) => {
  missing.push("stars");
  await page.route("**/stars/stars.bin", (route) => route.abort());
  await open(page, "?time=night&volume=0");
  await lookUp(page);
  const { upper, stars } = await brightness(page);
  console.log(`Without the stars: ${upper} and ${stars} points`);
  expect(upper).toBeLessThan(70);
  expect(stars).toBeLessThan(3);
  // About 15 points, but a leaf in the wind can hide it for a moment.
  await expect
    .poll(async () => (await brightness(page)).moon, { timeout: 90_000 })
    .toBeGreaterThanOrEqual(5);
});
