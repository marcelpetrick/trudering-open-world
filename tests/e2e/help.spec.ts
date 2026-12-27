// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-048: H opens the help overlay, H or Esc closes it, the game keeps running behind it.
// REQ-053: I or the About button opens the separate About overlay, also from the open help.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "./helpers/test";
import { policeRows } from "../../src/police/table";
import { enMenus } from "../../src/text/enMenus";
import { ABOUT } from "../../src/ui/about";
import { controlRows } from "../../src/ui/helpTables";
import { withoutPicture } from "./helpers/layout";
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

// These tests look at the page only. HELP_SCREENSHOTS asks for pictures with the game behind.
test.beforeEach(async ({ page }) => {
  if (!process.env.HELP_SCREENSHOTS) await withoutPicture(page);
});

test("the HUD hint line ends with H help", async ({ page }) => {
  await load(page);
  await expect(page.locator("#controls")).toHaveText(/ · H help$/);
});

test("REQ-009 the credits on the screen open in a new tab, so the game goes on", async ({
  page,
}) => {
  await load(page);
  const links = page.locator("#credit a");
  await expect(links).toHaveCount(3);
  for (const link of await links.all()) await expect(link).toHaveAttribute("target", "_blank");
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
  await expect(keys.locator("tbody tr")).toHaveCount(controlRows().length);
  for (const row of controlRows()) {
    const line = keys
      .locator("tbody tr")
      .filter({ has: page.getByRole("cell", { name: row.keys, exact: true }) });
    await expect(line.first()).toContainText(Object.values(row.does)[0] ?? "");
  }
  // The arrows stand on one line with the letters: such a cell is one line of text high.
  for (const name of ["W S ↑ ↓", "A D ← →"]) {
    const lines = await keys.getByRole("cell", { name, exact: true }).evaluate((cell) => {
      const text = document.createRange();
      text.selectNodeContents(cell);
      return new Set([...text.getClientRects()].map(({ top }) => Math.round(top))).size;
    });
    expect(lines, name).toBe(1);
  }
  await expect(dialog.getByRole("cell", { name: "Stick on the left" })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: "? button" })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: "?quality=high", exact: true })).toBeVisible();
  const folder = process.env.HELP_SCREENSHOTS;
  if (folder) await page.screenshot({ path: `${folder}/help.png` });
  else await page.screenshot({ path: testInfo.outputPath("help-desktop.png") });
});

test("REQ-051 the help explains the police chase and how to turn it off", async ({ page }) => {
  await load(page);
  await page.keyboard.press("KeyH");
  const dialog = helpDialog(page);
  await expect(dialog.getByRole("heading", { name: "Police chase", level: 3 })).toBeVisible();
  for (const [when, rule] of policeRows()) {
    const line = dialog
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: when, exact: true }) });
    await expect(line.getByRole("cell", { name: rule, exact: true })).toBeVisible();
  }
  await expect(dialog.getByText(enMenus.police.note)).toBeVisible();
});

const aboutDialog = (page: Page) => page.getByRole("dialog", { name: "About" });

test("the help starts with a short paragraph on what the project is", async ({ page }) => {
  await load(page);
  await page.keyboard.press("KeyH");
  const dialog = helpDialog(page);
  await expect(
    dialog.getByText(/^Trudering open world is an open-world browser game/),
  ).toBeVisible();
  // Who made it and the libraries are in the separate About overlay, not in Help.
  await expect(dialog.getByRole("link")).toHaveCount(0);
  await expect(dialog.getByText(ABOUT.maker)).toHaveCount(0);
});

test("REQ-053 I opens About with the maker, mail, project link, version, licence and libraries", async ({
  page,
}) => {
  const errors = await load(page);
  const dialog = aboutDialog(page);
  await expect(dialog).toBeHidden();
  await page.keyboard.press("KeyI");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog.getByRole("heading", { name: "About", level: 2 })).toBeVisible();
  await expect(helpDialog(page)).toBeHidden();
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
  const folder = process.env.HELP_SCREENSHOTS;
  if (folder) await page.screenshot({ path: `${folder}/about.png` });

  await page.keyboard.press("KeyI");
  await expect(dialog).toBeHidden();
  await page.keyboard.press("KeyI");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // Ctrl+I is the browser's; it does not open About.
  await page.keyboard.press("Control+KeyI");
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test("REQ-053 the About button in the help opens About; focus returns to the button before", async ({
  page,
}) => {
  const errors = await load(page);
  const sources = page.getByRole("button", { name: "Sources", exact: true });
  await page.keyboard.press("Tab");
  await expect(sources).toBeFocused();
  await page.keyboard.press("KeyH");
  const help = helpDialog(page);
  await help.getByRole("button", { name: "About", exact: true }).click();
  await expect(help).toBeHidden();
  const about = aboutDialog(page);
  await expect(about).toBeVisible();
  await expect(about.getByRole("button", { name: "Close" })).toBeFocused();
  await about.getByRole("button", { name: "Close" }).click();
  await expect(about).toBeHidden();
  await expect(sources).toBeFocused();
  expect(errors).toEqual([]);
});

test("REQ-053 only one overlay is open: I in the help switches to About, H does nothing in About", async ({
  page,
}) => {
  const errors = await load(page);
  const sources = page.getByRole("button", { name: "Sources", exact: true });
  await page.keyboard.press("Tab");
  await expect(sources).toBeFocused();
  await page.keyboard.press("KeyH");
  await expect(helpDialog(page)).toBeVisible();
  // I closes the help and opens About, like the About button; focus returns as there.
  await page.keyboard.press("KeyI");
  await expect(helpDialog(page)).toBeHidden();
  await expect(aboutDialog(page)).toBeVisible();
  await expect(aboutDialog(page).getByRole("button", { name: "Close" })).toBeFocused();
  await aboutDialog(page).getByRole("button", { name: "Close" }).click();
  await expect(aboutDialog(page)).toBeHidden();
  await expect(sources).toBeFocused();

  await page.keyboard.press("KeyI");
  await expect(aboutDialog(page)).toBeVisible();
  await page.keyboard.press("KeyH");
  await expect(aboutDialog(page)).toBeVisible();
  await expect(helpDialog(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(aboutDialog(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test("REQ-053 Space on the Close button of About closes it and is no handbrake", async ({
  page,
}) => {
  const errors = await load(page);
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await page.keyboard.press("KeyI");
  const about = aboutDialog(page);
  await expect(about.getByRole("button", { name: "Close" })).toBeFocused();
  // The game lets the Space keyup reach the focused button while About is open.
  await page.keyboard.press("Space");
  await expect(about).toBeHidden();
  // Space did not stay with the car as a handbrake: W drives off.
  const car = () => page.evaluate(() => window.__game?.car ?? { x: 0, z: 0 });
  const before = await car();
  await holdFor(page, "KeyW", 1.5);
  const after = await car();
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.5);
  expect(errors).toEqual([]);
});

test("REQ-053 move keys do nothing while About is open", async ({ page }) => {
  await load(page);
  const before = await player(page);
  await page.keyboard.press("KeyI");
  await expect(aboutDialog(page)).toBeVisible();
  const from = await ticks(page);
  await page.keyboard.down("KeyW");
  await ticksPassed(page, from, 90);
  await page.keyboard.up("KeyW");
  expect(await player(page)).toEqual(before);
  await page.keyboard.press("KeyI");
  await expect(aboutDialog(page)).toBeHidden();
  await holdFor(page, "KeyW", 1.5);
  const after = await player(page);
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.5);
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
  // The last table row is reachable by scrolling the dialog.
  const last = dialog.getByRole("cell", { name: "?quality=high", exact: true });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();

  // About fits too, and its library list at the end scrolls into view.
  await dialog.getByRole("button", { name: "About", exact: true }).click();
  const about = aboutDialog(page);
  await expect(about).toBeVisible();
  const fit = await about.boundingBox();
  expect((fit?.y ?? -1) >= 0 && (fit?.y ?? 0) + (fit?.height ?? 0) <= 360).toBe(true);
  expect((fit?.x ?? -1) >= 0 && (fit?.x ?? 0) + (fit?.width ?? 0) <= 390).toBe(true);
  const three = about.getByText(/^three \d/);
  await three.scrollIntoViewIfNeeded();
  await expect(three).toBeInViewport();
});
