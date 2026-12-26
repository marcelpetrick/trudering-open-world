// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-080: the menus load after the start: ahead of the first key, or when a key asks.
import { expect, test, type Page, type Route } from "./helpers/test";
import { goesOn, open, SLOW } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";

test.describe.configure({ timeout: 300_000 });
test.beforeEach(({ page }) => withoutPicture(page));

const menus = (url: URL) => /\/assets\/dialogs-.*\.js$/.test(url.pathname);
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });

test("REQ-073 the menus load without a key, and a key works while they still load", async ({
  page,
}) => {
  const held: Route[] = [];
  await page.route(menus, (route) => {
    held.push(route);
  });
  await open(page);
  // Nobody has pressed a key yet.
  await expect.poll(() => held.length, SLOW).toBe(1);
  await page.keyboard.press("KeyH");
  await page.keyboard.press("KeyO");
  await goesOn(page);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await held[0]?.continue();
  // The last wish counts.
  await expect(dialog(page, "Options")).toBeVisible(SLOW);
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await page.keyboard.press("KeyO");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(held).toHaveLength(1);
});

test("REQ-080 menus that do not load say so, and the next key loads them again", async ({
  page,
  missing,
}) => {
  missing.push("The menus did not load");
  let asked = 0;
  await page.route(menus, (route) => {
    asked++;
    return route.fulfill({ status: 404, body: "" });
  });
  await open(page);
  const failures = () =>
    page.evaluate(
      () => window.__guard?.missing.filter((text) => text.includes("menus")).length ?? 0,
    );
  await expect.poll(failures, SLOW).toBeGreaterThan(0);
  const hint = page.locator("#call-hint");
  // Nobody asked for a menu yet, so there is nothing to say on the screen.
  await expect(hint).toBeEmpty();
  await page.keyboard.press("KeyH");
  await expect(hint).toHaveText(
    "The menu did not load. Check the connection and try again, or load the page again.",
    SLOW,
  );
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(asked).toBe(2);
  await goesOn(page);

  await page.unroute(menus);
  await page.keyboard.press("KeyH");
  await expect(dialog(page, "Help")).toBeVisible(SLOW);
});
