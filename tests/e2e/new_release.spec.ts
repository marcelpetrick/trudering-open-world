// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080 in the built game: while a page is open, a newer release replaces its files. The player
// reads once that they should load the page again; a file that is only broken gives no such hint.
import { expect, test, type Page } from "./helpers/test";
import { goesOn, open, SLOW } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { drive, teleport } from "./helpers/police";

test.describe.configure({ timeout: 300_000 });
test.beforeEach(({ page }) => withoutPicture(page));

const PHOTO = "A photo of the ground did not load";
const HINT = "There is a new version of the game. Load the page again.";

/** Two places that are more than 1 km apart, so each needs photos that the other does not. */
const [START, FAR] = [
  { x: -84.5, z: -101.8, heading: 0 },
  { x: -1500, z: -100, heading: 0 },
];

/** From now on each photo has another size, and the page names the script that `script` returns. */
async function release(page: Page, script: (own: string) => string) {
  const asked = { photos: 0, pages: 0 };
  await page.route(/\/ground\/\d+_\d+\.webp/, (route) => {
    asked.photos++;
    return route.fulfill({ contentType: "image/webp", body: "newer" });
  });
  await page.route(
    (url) => url.pathname.endsWith("/"),
    async (route) => {
      asked.pages++;
      const response = await route.fetch();
      await route.fulfill({ response, body: script(await response.text()) });
    },
  );
  return asked;
}

/** Notes every text that the hint shows. */
const watchHint = (page: Page) =>
  page.evaluate(() => {
    const hint = document.querySelector("#call-hint") as HTMLElement;
    const said: string[] = [];
    Object.assign(window, { __said: said });
    new MutationObserver(() => {
      if (hint.textContent) said.push(hint.textContent);
    }).observe(hint, { childList: true });
  });
const said = (page: Page) =>
  page.evaluate(() => (window as unknown as { __said: string[] }).__said);

test("REQ-080 a photo of a newer release gives the hint to load again, once", async ({
  page,
  missing,
}) => {
  missing.push(PHOTO);
  await open(page, "?teleport&volume=0");
  await drive(page);
  await watchHint(page);
  const asked = await release(page, (html) => html.replace(/index-[\w-]+\.js/, "index-newer.js"));
  await teleport(page, FAR);
  await expect(page.locator("#call-hint")).toHaveText(HINT, SLOW);
  await expect(page.locator("#call-hint")).toBeEmpty(SLOW);

  const photos = asked.photos;
  await teleport(page, { ...FAR, x: FAR.x + 30 });
  await expect.poll(() => asked.photos, SLOW).toBeGreaterThan(photos);
  await goesOn(page);
  expect(await said(page)).toEqual([HINT]);
  expect(asked.pages).toBe(1);
});

test("REQ-080 a broken photo of the same release gives no hint", async ({ page, missing }) => {
  missing.push(PHOTO);
  await open(page, "?teleport&volume=0");
  await drive(page);
  await watchHint(page);
  const asked = await release(page, (html) => html);
  await teleport(page, FAR);
  await expect.poll(() => asked.pages, SLOW).toBe(1);
  await teleport(page, START);
  await goesOn(page);
  expect(await said(page)).toEqual([]);
});
