// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-048: H opens the help overlay, H or Esc closes it, the game keeps running behind it.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { ABOUT } from "../../src/ui/about";
import { CONTROL_ROWS } from "../../src/ui/controls";
import { holdFor, ticks, ticksPassed } from "./helpers/simTime";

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

const player = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    return { x: view.player.x, z: view.player.z, mode: view.mode };
  });

const helpDialog = (page: Page) => page.getByRole("dialog", { name: "Help" });

test("the HUD hint line ends with H help", async ({ page }) => {
  await load(page);
  await expect(page.locator("#controls")).toHaveText(/ · H help$/);
});

test("H opens the help and H or Esc closes it; keyboard focus returns", async ({ page }) => {
  const errors = await load(page);
  const dialog = helpDialog(page);
  await expect(dialog).toBeHidden();

  await page.keyboard.press("KeyH");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog.getByRole("heading", { name: "Help", level: 2 })).toBeVisible();
  await page.keyboard.press("KeyH");
  await expect(dialog).toBeHidden();

  await page.keyboard.press("KeyH");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Esc does not cost a Tab: the next Tab reaches the first button of the page.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Sources", exact: true })).toBeFocused();

  // Ctrl+H is the browser's; it does not open the help.
  await page.keyboard.press("Control+KeyH");
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test("keyboard focus returns to the button that had it before the help opened", async ({
  page,
}) => {
  const errors = await load(page);
  const dialog = helpDialog(page);
  const sources = page.getByRole("button", { name: "Sources", exact: true });
  await page.keyboard.press("Tab");
  await expect(sources).toBeFocused();
  await page.keyboard.press("KeyH");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(sources).toBeFocused();
  expect(errors).toEqual([]);
});

test("the help lists every key of the shared table and the touch gestures", async ({
  page,
}, testInfo) => {
  await load(page);
  await page.keyboard.press("KeyH");
  const dialog = helpDialog(page);
  await expect(dialog).toBeVisible();
  const keys = dialog.locator("table").first();
  await expect(keys.locator("tbody tr")).toHaveCount(CONTROL_ROWS.length);
  for (const row of CONTROL_ROWS) {
    const line = keys
      .locator("tbody tr")
      .filter({ has: page.getByRole("cell", { name: row.keys, exact: true }) });
    await expect(line.first()).toContainText(Object.values(row.does)[0] ?? "");
  }
  await expect(dialog.getByRole("cell", { name: "Stick on the left" })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: "? button" })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: "?quality=high", exact: true })).toBeVisible();
  const folder = process.env["HELP_SCREENSHOTS"];
  if (folder) await page.screenshot({ path: `${folder}/help-desktop.png` });
  else await page.screenshot({ path: testInfo.outputPath("help-desktop.png") });
});

test("the About part shows the maker, mail, project link, version, licence and libraries", async ({
  page,
}) => {
  await load(page);
  await page.keyboard.press("KeyH");
  const dialog = helpDialog(page);
  await expect(dialog.getByText(ABOUT.maker)).toBeVisible();
  const mail = dialog.getByRole("link", { name: ABOUT.mail });
  await expect(mail).toHaveAttribute("href", `mailto:${ABOUT.mail}`);
  const project = dialog.getByRole("link", { name: ABOUT.project });
  await expect(project).toHaveAttribute("href", ABOUT.project);
  await expect(project).toHaveAttribute("target", "_blank");
  await expect(project).toHaveAttribute("rel", "noopener");
  const version = (await page.locator("#version").textContent()) ?? "";
  expect(version).toMatch(/^v\d+\.\d+\.\d+$/);
  await expect(dialog.getByText(`Version: ${version}`)).toBeVisible();
  await expect(dialog.getByText(`Licence: ${ABOUT.licence}`)).toBeVisible();

  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
    dependencies: Record<string, string>;
  };
  for (const [name, wanted] of Object.entries(pkg.dependencies)) {
    // Exact: "@types/three 0.187.0 — MIT" under "Built with" contains the same text.
    await expect(dialog.getByText(`${name} ${wanted} — MIT`, { exact: true })).toBeVisible();
  }
  const folder = process.env["HELP_SCREENSHOTS"];
  await dialog.getByRole("button", { name: "Sources and licences" }).scrollIntoViewIfNeeded();
  if (folder) await page.screenshot({ path: `${folder}/help-about.png` });
});

test("the game keeps running behind the help but ignores move keys while it is open", async ({
  page,
}) => {
  await load(page);
  const before = await player(page);
  await page.keyboard.press("KeyH");
  await expect(helpDialog(page)).toBeVisible();

  // Simulation steps go on, yet W does not move the walker.
  const from = await ticks(page);
  await page.keyboard.down("KeyW");
  await ticksPassed(page, from, 90);
  await page.keyboard.up("KeyW");
  expect(await player(page)).toEqual(before);
  expect(await ticks(page)).toBeGreaterThanOrEqual(from + 90);

  await page.keyboard.press("KeyH");
  await expect(helpDialog(page)).toBeHidden();
  await holdFor(page, "KeyW", 1.5);
  const after = await player(page);
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.5);
});

test("a key held down when the help opens stops the walker", async ({ page }) => {
  await load(page);
  await page.keyboard.down("KeyW");
  const from = await ticks(page);
  await ticksPassed(page, from, 30);
  await page.keyboard.press("KeyH");
  await expect(helpDialog(page)).toBeVisible();
  // The walker eases to a stop within a few steps; after that it stays where it is.
  const settle = await ticks(page);
  await ticksPassed(page, settle, 45);
  const stopped = await player(page);
  const mark = await ticks(page);
  await ticksPassed(page, mark, 60);
  expect(await player(page)).toEqual(stopped);
  await page.keyboard.up("KeyW");
});

test("the Sources button of the help closes it and opens the Sources dialog", async ({ page }) => {
  await load(page);
  await page.keyboard.press("KeyH");
  const help = helpDialog(page);
  await help.getByRole("button", { name: "Sources and licences" }).click();
  await expect(help).toBeHidden();
  const sources = page.getByRole("dialog", { name: "Sources and licences" });
  await expect(sources).toBeVisible();
  // H does nothing while the Sources dialog is open.
  await page.keyboard.press("KeyH");
  await expect(help).toBeHidden();
  await expect(sources).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sources).toBeHidden();
  await expect(page.getByRole("button", { name: "Sources", exact: true })).toBeFocused();
});

test("the help fits a small window and scrolls inside the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await load(page);
  await page.keyboard.press("KeyH");
  const dialog = helpDialog(page);
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.y ?? -1) >= 0 && (box?.y ?? 0) + (box?.height ?? 0) <= 360).toBe(true);
  expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 390).toBe(true);
  // The About part at the end is reachable by scrolling the dialog.
  await dialog.getByRole("link", { name: ABOUT.mail }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("link", { name: ABOUT.mail })).toBeInViewport();
});
