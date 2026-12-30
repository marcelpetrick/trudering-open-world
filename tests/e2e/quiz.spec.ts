// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-100: the question after a catch in the built game: a wrong answer sends the player to the start
// on foot and keeps the vehicle for 60 s, an error of the question leaves them free, and in the tank the
// question comes only after the arrest scene.
import { expect, test, type Page } from "./helpers/test";
import { moves, playFast } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { drive, load, startChase, teleport } from "./helpers/police";
import { allLoaded, drawnNow, ticks, ticksPassed } from "./helpers/simTime";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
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
async function caught(page: Page, speed = 4) {
  await withoutPicture(page);
  await playFast(page, speed);
  const errors = await load(page, "&volume=0&quiz=6x7", { arrestScene: false });
  await allLoaded(page);
  const start = await now(page);
  await drive(page);
  await teleport(page, FAR);
  await startChase(page);
  await expect(page.getByRole("dialog", { name: "The police have a question" })).toBeVisible(SLOW);
  return { errors, start };
}

const carOnMap = (page: Page) => page.evaluate(() => window.__minimap?.car !== undefined);

/** Puts the player on foot there. */
const put = (page: Page, { x, z }: { x: number; z: number }) =>
  page.evaluate(
    ([x, z]) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "walker", x: number, z: number, heading: number) => void;
      };
      __teleport("walker", x, z, 0);
    },
    [x, z] as const,
  );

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
  // The pound is far off the map: no dot at the edge points to it.
  await drawnNow(page);
  expect(await carOnMap(page)).toBe(false);

  await tapS(page);
  await expect(page.locator("#call-hint")).toContainText("Your car is impounded.");
  await page.waitForFunction(() => window.__game?.police?.quiz?.impounded === false, null, SLOW);
  expect((await ticks(page)) - stopped).toBeGreaterThanOrEqual(QUIZ.impound * 60);
  await tapS(page);
  await expect
    .poll(async () => apart((await now(page)).car, (await now(page)).player), SLOW)
    .toBeLessThan(7);
  await drawnNow(page);
  expect(await carOnMap(page)).toBe(true);
  expect(errors).toEqual([]);
});

test("REQ-100, REQ-098 a car of the street taken in the 60 s is on the map, and S calls it", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const streets = page.waitForResponse(/\/streetlife\.json(\?|$)/);
  // At the normal speed, so that the 60 s last for the whole test.
  const { errors, start } = await caught(page, 1);
  const { parkedCars } = (await (await streets).json()) as { parkedCars: number[][] };
  const dialog = page.getByRole("dialog", { name: "The police have a question" });
  await page.keyboard.type("41");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden(SLOW);
  expect(await now(page)).toMatchObject({ mode: "walk", quiz: { impounded: true, away: true } });

  const [x = 0, z = 0, heading = 0] = parkedCars[0] ?? [];
  const beside = { x: x + 2.2 * Math.cos(heading), z: z - 2.2 * Math.sin(heading) };
  await put(page, beside);
  const take = () => page.evaluate(() => window.__game?.take);
  await expect.poll(async () => (await take())?.offers, SLOW).toBe("parked");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode, SLOW).toBe("car");
  const taken = await now(page);
  expect(apart(taken.car, { x, z })).toBeLessThan(1);
  expect(taken.quiz).toMatchObject({ impounded: true, away: false });
  // The impounded one is none of the left cars.
  expect((await take())?.left).toEqual([]);
  await drawnNow(page);
  expect(await carOnMap(page)).toBe(true);

  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode, SLOW).toBe("walk");
  await put(page, start.player);
  expect(apart((await now(page)).car, start.player)).toBeGreaterThan(20);
  await tapS(page);
  expect((await now(page)).quiz).toMatchObject({ impounded: true });
  await expect
    .poll(async () => apart((await now(page)).car, (await now(page)).player), SLOW)
    .toBeLessThan(7);
  expect(errors).toEqual([]);
});

test("REQ-100 a reload during the question or in the 60 s leaves the player free, with the car", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const { errors, start } = await caught(page);
  /** The player stands at the start on foot, the car is there and drives, and nobody asks or holds. */
  const free = async () => {
    await page.reload();
    await page.waitForFunction(() => window.__ready === true, null, SLOW);
    await allLoaded(page);
    // An open question would stop the steps of the game.
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await ticksPassed(page, await ticks(page), 30);
    expect(await now(page)).toEqual({
      ...start,
      quiz: { open: false, question: undefined, away: false, impounded: false },
    });
    expect(await page.evaluate(() => window.__game?.police?.phase)).toBe("idle");
    await drive(page);
    await moves(page, 3);
  };
  await free();

  // The second catch, with a wrong answer: the car is at the pound when the page loads again.
  await teleport(page, FAR);
  await startChase(page);
  const dialog = page.getByRole("dialog", { name: "The police have a question" });
  await expect(dialog).toBeVisible(SLOW);
  await page.keyboard.type("41");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden(SLOW);
  expect(await now(page)).toMatchObject({ mode: "walk", quiz: { away: true, impounded: true } });
  await free();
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

test("REQ-100, REQ-061 in the tank the question comes after the arrest scene, and a right answer leaves the tank", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await page.addInitScript((key) => localStorage.setItem(key, "tank"), VEHICLE_STORAGE_KEY);
  await withoutPicture(page);
  await playFast(page, 3);
  const errors = await load(page, "&volume=0&quiz=6x7");
  await allLoaded(page);
  await drive(page);
  await teleport(page, FAR);
  // Notes what the player had before them in each picture, and since which step.
  await page.evaluate(() => {
    const seen: { what: string; since: number }[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const { arrest, quiz } = window.__game?.police ?? {};
      const what = `${arrest?.act ?? "no scene"}, ${quiz?.open ? "question" : "no question"}`;
      if (seen.at(-1)?.what !== what) seen.push({ what, since: window.__game?.ticks ?? 0 });
      requestAnimationFrame(look);
    };
    look();
  });
  await startChase(page);
  const dialog = page.getByRole("dialog", { name: "The police have a question" });
  await expect(dialog).toBeVisible(SLOW);
  const seen = await page.evaluate(
    () => (window as unknown as { seen: { what: string; since: number }[] }).seen,
  );
  // The police ask one step after the end of the scene. Three steps make a picture here, so now and then
  // one picture falls between them.
  const lasting = seen.filter(({ since }, at) => (seen[at + 1]?.since ?? Infinity) - since > 3);
  expect(lasting.map(({ what }) => what).filter((what) => !what.startsWith("approach"))).toEqual([
    "no scene, no question",
    "beat, no question",
    "back, no question",
    "no scene, question",
  ]);
  const before = await now(page);
  await page.keyboard.type("42");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden(SLOW);
  const free = await now(page);
  expect(free).toMatchObject({ mode: "walk", car: before.car, quiz: { away: false } });
  expect(apart(free.player, free.car)).toBeLessThan(5);
  await drive(page);
  expect(await page.evaluate(() => window.__game?.car.vehicle)).toBe("tank");
  await moves(page, 3);
  expect(errors).toEqual([]);
});
