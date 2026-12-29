// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-100: the question after a catch in the built game: a wrong answer sends the player to the start
// on foot and keeps the vehicle for 60 s, and an error of the question leaves them free.
import { expect, test, type Page } from "./helpers/test";
import { moves, playFast } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { drive, load, startChase, teleport } from "./helpers/police";
import { allLoaded, ticks, ticksPassed } from "./helpers/simTime";
import { POUND, QUIZ } from "../../src/police/quiz";

/** A street far from the start. */
const FAR = { x: -1059.66, z: 787.38, heading: -2.7095 };
const SLOW = { timeout: 120_000 };

const now = (page: Page) =>
  page.evaluate(() => {
    const { mode, player, car, police } = window.__game ?? {};
    if (!mode || !player || !car) throw new Error("window.__game is not set");
    return { mode, player: { ...player }, car: { x: car.x, z: car.z }, quiz: police?.quiz };
  });
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

/** Caught in the car, far from the start, up to the question; where the game began. */
async function caught(page: Page) {
  await withoutPicture(page);
  await playFast(page, 4);
  const errors = await load(page, "&volume=0&quiz=6x7", { arrestScene: false });
  await allLoaded(page);
  const start = await now(page);
  await drive(page);
  await teleport(page, FAR);
  await startChase(page);
  await expect(page.getByRole("dialog", { name: "The police have a question" })).toBeVisible(SLOW);
  return { errors, start };
}

/** One short tap of S, at once, so that a slow machine does not hold it. */
const tapS = (page: Page) =>
  page.evaluate(() => {
    for (const type of ["keydown", "keyup"])
      window.dispatchEvent(new KeyboardEvent(type, { code: "KeyS", cancelable: true }));
  });

test("REQ-100 a wrong answer: the start on foot, the car impounded for 60 s, then it comes", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const { errors, start } = await caught(page);
  const dialog = page.getByRole("dialog", { name: "The police have a question" });
  const entry = dialog.getByRole("textbox");
  const stopped = await ticks(page);
  // Neither Esc nor a key of the game gets out of it, and an empty entry is no answer.
  for (const key of ["Escape", "Escape", "KeyF", "KeyH", "KeyG"]) await page.keyboard.press(key);
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await entry.fill("");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status")).toHaveText("Type a number, please.");
  expect(await now(page)).toMatchObject({ mode: "car", quiz: { open: true } });
  expect(await ticks(page)).toBe(stopped);

  await page.keyboard.type("41");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status")).toContainText("6 × 7 = 42");
  await expect(dialog).toBeHidden(SLOW);
  const home = await now(page);
  expect(home).toMatchObject({ mode: "walk", car: { x: POUND.x, z: POUND.z } });
  expect(apart(home.player, start.player)).toBeLessThan(5);

  await tapS(page);
  await expect(page.locator("#call-hint")).toContainText("Your car is impounded.");
  await page.waitForFunction(() => window.__game?.police?.quiz?.impounded === false, null, SLOW);
  expect((await ticks(page)) - stopped).toBeGreaterThanOrEqual(QUIZ.impound * 60);
  await tapS(page);
  await expect
    .poll(async () => apart((await now(page)).car, (await now(page)).player), SLOW)
    .toBeLessThan(7);
  expect(errors).toEqual([]);
});

test("REQ-100, REQ-080 an error of the question leaves the player free, with the car", async ({
  page,
  allowed,
}) => {
  test.setTimeout(400_000);
  allowed.push("question");
  await caught(page);
  await page.evaluate(() => window.__guard?.breakNext?.("question"));
  await page.keyboard.press("Digit4");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await ticksPassed(page, await ticks(page), 30);
  expect(await now(page)).toMatchObject({ mode: "car", quiz: { open: false, away: false } });
  await moves(page, 3);
});
