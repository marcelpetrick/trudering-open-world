// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-106: the player chooses own keys in the options, with the keyboard alone or with a mouse. The
// new key works at once and after a reload, every text names it, and Delete brings the old one back.
import { expect, test, type Page } from "./helpers/test";
import { withoutPicture } from "./helpers/layout";
import { holdFor } from "./helpers/simTime";
import { KEYS_STORAGE_KEY } from "../../src/input/keyStore";

const ready = (page: Page) =>
  page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
const dialogOf = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const saved = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "null") as unknown,
    KEYS_STORAGE_KEY,
  );

/** How far the player walks while the key is down (m). */
async function walked(page: Page, key: string) {
  const place = () =>
    page.evaluate(() => {
      const { x = NaN, z = NaN } = window.__game?.player ?? {};
      return { x, z };
    });
  const from = await place();
  await holdFor(page, key, 0.3);
  const to = await place();
  return Math.hypot(to.x - from.x, to.z - from.z);
}

/** Tab until the control with this name has the focus. */
async function tabTo(page: Page, name: string | RegExp) {
  const button = page.locator("dialog[open]").last().getByRole("button", { name });
  for (let press = 0; press < 80; press++) {
    if (await button.evaluate((one) => one === document.activeElement)) return button;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${name}`);
}

test.beforeEach(({ page }) => withoutPicture(page));

test("REQ-106 a key changed with the keyboard alone works, stays after a reload, and goes back", async ({
  page,
}) => {
  test.setTimeout(300_000);
  // A German keyboard, whatever machine runs the test.
  await page.addInitScript(() => {
    const signs = new Map([
      ["KeyW", "w"],
      ["Semicolon", "ö"],
    ]);
    Object.defineProperty(navigator, "keyboard", {
      value: { getLayoutMap: () => Promise.resolve(signs) },
    });
  });
  await page.goto("./?volume=0");
  await ready(page);
  const line = page.locator("#controls");
  await expect(line).toContainText("WASD walk");

  const openKeys = async () => {
    await page.keyboard.press("KeyO");
    await expect(dialogOf(page, "Options")).toBeVisible();
    await tabTo(page, "Change the keys");
    await page.keyboard.press("Enter");
    await expect(dialogOf(page, "Own keys")).toBeVisible();
  };
  const closeKeys = async () => {
    await page.keyboard.press("Escape");
    await expect(dialogOf(page, "Own keys")).toBeHidden();
    await expect(page.getByRole("button", { name: "Change the keys" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  };

  await openKeys();
  const keys = dialogOf(page, "Own keys");
  await tabTo(page, /^Forward:/);
  await page.keyboard.press("Enter");
  await expect(keys.getByRole("status")).toContainText("Press the new key for “Forward”");
  // Esc ends the waiting and not the dialog.
  await page.keyboard.press("Escape");
  const forward = keys.getByRole("button", { name: /^Forward:/ });
  await expect(forward).toHaveAccessibleName("Forward: W or arrow up");
  await expect(forward).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("KeyH");
  await expect(keys.getByRole("status")).toContainText("H is always for “Help”");
  await page.keyboard.press("Semicolon");
  await expect(forward).toHaveAccessibleName("Forward: Ö");
  await expect(keys.getByRole("status")).toHaveText("Forward: Ö.");
  await expect(forward).toBeFocused();
  await closeKeys();

  const works = async () => {
    await expect(line).toContainText("ÖASD walk");
    expect(await walked(page, "KeyW")).toBe(0);
    expect(await walked(page, "Semicolon")).toBeGreaterThan(0.1);
  };
  await works();
  await page.reload();
  await ready(page);
  await works();
  await page.keyboard.press("KeyH");
  await expect(
    dialogOf(page, "Help").getByRole("cell", { name: "Ö S ↓", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await openKeys();
  await tabTo(page, /^Forward:/);
  await page.keyboard.press("Delete");
  await expect(forward).toHaveAccessibleName("Forward: W or arrow up");
  expect(await saved(page)).toEqual({ version: 1, sets: { alone: {} } });
  await closeKeys();
  await expect(line).toContainText("WASD walk");
  expect(await walked(page, "Semicolon")).toBe(0);
  expect(await walked(page, "KeyW")).toBeGreaterThan(0.1);
});

for (const [name, viewport] of [
  ["narrow", { width: 360, height: 560 }],
  ["low", { width: 800, height: 330 }],
] as const)
  test(`REQ-106 the mouse swaps two keys in a ${name} window, also when the browser keeps nothing`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    });
    await page.goto("./?volume=0");
    await ready(page);
    await page.keyboard.press("KeyO");
    await page.getByRole("button", { name: "Change the keys" }).click();
    const keys = dialogOf(page, "Own keys");
    await expect(keys).toBeVisible();
    const box = await keys.boundingBox();
    if (!box) throw new Error("no dialog");
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(await keys.evaluate((one) => one.scrollWidth - one.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`keys-${name}.png`) });

    const horn = keys.getByRole("button", { name: /^Horn:/ });
    await horn.click();
    await page.keyboard.press("KeyR");
    await expect(keys.getByRole("status")).toHaveText(
      "R is in use for: Repair the car. Swap the keys?",
    );
    await page.screenshot({ path: test.info().outputPath(`keys-swap-${name}.png`) });
    await keys.getByRole("button", { name: "Swap the keys" }).click();
    await expect(horn).toHaveAccessibleName("Horn: R");
    await expect(keys.getByRole("button", { name: /^Repair the car:/ })).toHaveAccessibleName(
      "Repair the car: B",
    );
    await expect(keys.getByRole("status")).toContainText("The browser does not keep your keys.");
    // The row with the focus lies below the bar.
    const [bar, row] = [await keys.locator("form").boundingBox(), await horn.boundingBox()];
    expect(row?.y).toBeGreaterThanOrEqual((bar?.y ?? NaN) + (bar?.height ?? NaN) - 1);

    await keys.getByText("Blue", { exact: true }).click();
    await expect(keys.getByRole("button", { name: /^Boost:/ })).toHaveAccessibleName("Boost: /");
    await page.screenshot({ path: test.info().outputPath(`keys-blue-${name}.png`) });
    await keys.getByText("One player", { exact: true }).click();
    const reset = await tabTo(page, "All standard keys");
    await page.keyboard.press("Enter");
    await expect(horn).toHaveAccessibleName("Horn: B");
    // Two rows have lost their small button, and the focus stays where it was all the same.
    await expect(reset).toBeFocused();
  });
