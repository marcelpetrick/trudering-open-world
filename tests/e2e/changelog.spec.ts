// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-055: L or the What's new button in the help lists every release with its date and time.
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { releaseTimeText, withBuildTime } from "../../src/ui/changelogOverlay";
import { RELEASES } from "../../src/ui/releases";
import { overlaps, withoutPicture } from "./helpers/layout";
import { holdFor, ticks, ticksPassed } from "./helpers/simTime";

const VERSION = readFileSync(new URL("../../VERSION", import.meta.url), "utf8").trim();
// The release pipeline builds and tests with RELEASE_TIME, every other run without it.
const EXPECTED = withBuildTime(RELEASES, VERSION, process.env.RELEASE_TIME ?? null);

async function load(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return errors;
}

const dialogOf = (page: Page, name = "What's new") => page.getByRole("dialog", { name });
const player = (page: Page) => page.evaluate(() => ({ ...window.__game?.player }));

/** Every release stands in the dialog, newest first, with its time in this time zone. */
async function expectReleases(dialog: Locator, timeZone: string) {
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(
    EXPECTED.map(
      ({ version, released }) =>
        `v${version} ${released ? releaseTimeText(released, timeZone) : "not released yet"}`,
    ),
  );
  await expect(dialog.getByRole("listitem")).toHaveText(EXPECTED.flatMap(({ changes }) => changes));
  const times = await dialog
    .locator("time")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("datetime")));
  expect(times).toEqual(EXPECTED.flatMap(({ released }) => released ?? []));
}

// These tests look at the page only, not at the 3D picture behind it.
test.beforeEach(({ page }) => withoutPicture(page));

test.describe("on a desktop in Munich", () => {
  test.use({ viewport: { width: 1280, height: 720 }, timezoneId: "Europe/Berlin" });

  test("REQ-055 L opens What's new with every release; L and Esc close it and focus returns", async ({
    page,
  }) => {
    const errors = await load(page);
    const news = dialogOf(page);
    const sources = page.getByRole("button", { name: "Sources", exact: true });
    await expect(news).toBeHidden();
    await page.keyboard.press("Tab");
    await expect(sources).toBeFocused();

    await page.keyboard.press("KeyL");
    await expect(news).toBeVisible();
    await expect(news).toHaveAttribute("aria-modal", "true");
    await expect(news.getByRole("button", { name: "Close" })).toBeFocused();
    await expectReleases(news, "Europe/Berlin");
    await expect(news.getByText("22 Dec 2026, 15:49 CET", { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("changelog-desktop.png") });
    // The other overlay keys do nothing here.
    for (const key of ["KeyH", "KeyI", "KeyO"]) await page.keyboard.press(key);
    for (const name of ["Help", "About", "Options"])
      await expect(dialogOf(page, name)).toBeHidden();
    await page.keyboard.press("KeyL");
    await expect(news).toBeHidden();
    await expect(sources).toBeFocused();

    await page.keyboard.press("KeyL");
    await expect(news).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(news).toBeHidden();
    await expect(sources).toBeFocused();
    // Ctrl+L is the browser's.
    await page.keyboard.press("Control+KeyL");
    await expect(news).toBeHidden();

    // The button in the help and L there switch to What's new; focus returns as before.
    const help = dialogOf(page, "Help");
    for (const open of [
      () => help.getByRole("button", { name: "What's new", exact: true }).click(),
      () => page.keyboard.press("KeyL"),
    ]) {
      await page.keyboard.press("KeyH");
      await expect(help).toBeVisible();
      await open();
      await expect(help).toBeHidden();
      await expect(news).toBeVisible();
      await news.getByRole("button", { name: "Close" }).click();
      await expect(news).toBeHidden();
      await expect(sources).toBeFocused();
    }
    expect(errors).toEqual([]);
  });

  test("REQ-055 move keys do nothing while What's new is open", async ({ page }) => {
    await load(page);
    const before = await player(page);
    await page.keyboard.press("KeyL");
    await expect(dialogOf(page)).toBeVisible();
    const from = await ticks(page);
    await page.keyboard.down("KeyW");
    await ticksPassed(page, from, 90);
    await page.keyboard.up("KeyW");
    expect(await player(page)).toEqual(before);
    await page.keyboard.press("KeyL");
    await expect(dialogOf(page)).toBeHidden();
    await holdFor(page, "KeyW", 1.5);
    expect(await player(page)).not.toEqual(before);
  });
});

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box");
  return box;
}

for (const [name, viewport, timezoneId] of [
  ["upright", { width: 390, height: 844 }, "Europe/Berlin"],
  ["sideways", { width: 844, height: 390 }, "America/New_York"],
] as const) {
  test.describe(`a phone held ${name}`, () => {
    test.use({ viewport, timezoneId, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    test(`REQ-055 the ? help opens What's new, which fits and scrolls, in ${timezoneId}`, async ({
      page,
    }) => {
      const errors = await load(page);
      const question = page.getByRole("button", { name: "Help", exact: true });
      await question.tap();
      const help = dialogOf(page, "Help");
      const boxes = [];
      for (const text of ["About", "Options", "What's new", "Sources and licences"]) {
        const button = help.getByRole("button", { name: text, exact: true });
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = await boxOf(button);
        // Wrapped or in one row, the buttons keep at least 8 px between them.
        const grown = {
          ...box,
          x: box.x - 8,
          y: box.y - 8,
          width: box.width + 16,
          height: box.height + 16,
        };
        for (const other of boxes) expect(overlaps(grown, other), text).toBe(false);
        boxes.push(box);
      }
      await page.screenshot({ path: test.info().outputPath(`help-${name}.png`) });
      await help.getByRole("button", { name: "What's new", exact: true }).tap();
      await expect(help).toBeHidden();

      const news = dialogOf(page);
      await expect(news).toBeVisible();
      await expectReleases(news, timezoneId);
      const fit = await boxOf(news);
      expect(fit.x).toBeGreaterThanOrEqual(0);
      expect(fit.y).toBeGreaterThanOrEqual(0);
      expect(fit.x + fit.width).toBeLessThanOrEqual(viewport.width);
      expect(fit.y + fit.height).toBeLessThanOrEqual(viewport.height);
      await page.screenshot({ path: test.info().outputPath(`changelog-${name}.png`) });

      // Only up and down: nothing is wider than the dialog, and the page stays where it is.
      const scroll = await news.evaluate((node) => {
        node.scrollTo(0, node.scrollHeight);
        return { wide: node.scrollWidth - node.clientWidth, top: node.scrollTop, page: scrollY };
      });
      expect(scroll.wide).toBeLessThanOrEqual(0);
      expect(scroll.top).toBeGreaterThan(0);
      expect(scroll.page).toBe(0);
      await expect(news.getByRole("listitem").last()).toBeInViewport({ ratio: 1 });
      // The bar with the Close button stays in view.
      const close = news.getByRole("button", { name: "Close" });
      await expect(close).toBeInViewport({ ratio: 1 });
      await close.tap();
      await expect(news).toBeHidden();
      await expect(question).toBeFocused();
      expect(errors).toEqual([]);
    });
  });
}
