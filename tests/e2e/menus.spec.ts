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
  const gone = { status: 404, body: "" };
  const held: Route[] = [];
  let asked = 0;
  await page.route(menus, (route) => {
    // The first answer waits until the texts of the hint are recorded.
    if (++asked > 1) return route.fulfill(gone);
    held.push(route);
  });
  await open(page);
  await expect.poll(() => held.length, SLOW).toBe(1);
  const hint = page.locator("#call-hint");
  // Every text of the hint: a wrong one would be gone again after 3 s.
  const said = await hint.evaluateHandle((note) => {
    const texts: string[] = [];
    new MutationObserver(() => {
      if (note.textContent) texts.push(note.textContent);
    }).observe(note, { childList: true });
    return texts;
  });
  await held[0]?.fulfill(gone);
  const failures = () =>
    page.evaluate(
      () => window.__guard?.missing.filter((text) => text.includes("menus")).length ?? 0,
    );
  await expect.poll(failures, SLOW).toBeGreaterThan(0);
  // Nobody asked for a menu yet, so there is nothing to say on the screen.
  expect(await said.jsonValue()).toEqual([]);
  await page.keyboard.press("KeyH");
  const sorry =
    "The menu did not load. Check the connection and try again, or load the page again.";
  await expect(hint).toHaveText(sorry, SLOW);
  expect(await said.jsonValue()).toEqual([sorry]);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(asked).toBe(2);
  await goesOn(page);

  await page.unroute(menus);
  await page.keyboard.press("KeyH");
  await expect(dialog(page, "Help")).toBeVisible(SLOW);
});
