// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098, REQ-100, REQ-015, REQ-084: on a German phone a finger takes a parked car, and answers the
// question of the police on the number pad, which fits the screen sideways and upright.
import { LANGUAGE_KEY } from "../../src/text/choice";
import { playFast, SLOW } from "./helpers/guard";
import {
  coveredControls,
  outsideScreen,
  overlappingPairs,
  shownParts,
  withoutPicture,
} from "./helpers/layout";
import { load, startChase } from "./helpers/police";
import { allLoaded, drawnNow } from "./helpers/simTime";
import { beside, now, parkedCars, put } from "./helpers/street";
import { expect as baseExpect, test, type Page } from "./helpers/test";

const expect = baseExpect.configure(SLOW);

const SIDEWAYS = { width: 844, height: 390 };
/** The smallest phone that is still sold, held upright. */
const UPRIGHT = { width: 375, height: 667 };
/** The least size of a touch button (px). */
const LEAST = 44;

test.use({ viewport: SIDEWAYS, deviceScaleFactor: 1, hasTouch: true, isMobile: true });

/** The question with its pad is on the screen as a whole, and each key is large enough. */
async function padFits(page: Page) {
  const parts = await shownParts(page, "dialog.quiz :is(h2, p, input, button)");
  const keys = parts.filter(({ name }) => /^(button|Letzte Ziffer löschen|Antworten)$/.test(name));
  expect(keys).toHaveLength(12);
  for (const { box } of keys) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(LEAST);
  expect(outsideScreen(page, parts)).toEqual([]);
  expect(overlappingPairs(parts)).toEqual([]);
}

test("REQ-098 REQ-100 in German a finger takes a car and answers the police, and then drives on", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await page.addInitScript((key) => localStorage.setItem(key, "de"), LANGUAGE_KEY);
  await withoutPicture(page);
  await playFast(page, 3);
  const parked = parkedCars(page);
  const errors = await load(page, "&volume=0&quiz=6x7", { arrestScene: false });
  await allLoaded(page);
  const [car] = await parked;
  if (!car) throw new Error("no parked car");

  await test.step("the button takes the car", async () => {
    await put(page, "walker", beside(car, 0, 2.2));
    const take = page.getByRole("button", { name: "Dieses Auto nehmen", exact: true });
    await expect(take).toBeVisible();
    await expect(take).toHaveText("Nehmen");
    await expect(page.locator("#door-hint")).toHaveText("Tipp auf Nehmen: dieses Auto gehört dir");
    expect((await coveredControls(page)).pairs).toEqual([]);
    await take.tap();
    await expect.poll(async () => (await now(page)).mode).toBe("car");
    expect((await now(page)).car.taken).toBeDefined();
  });

  await test.step("the number pad answers the question", async () => {
    await startChase(page);
    const question = page.getByRole("dialog", { name: "Die Polizei hat eine Frage" });
    await expect(question).toBeVisible();
    const entry = question.getByRole("textbox", { name: "Wie viel ist 6 × 7?" });
    // No keyboard of the phone opens.
    await expect(entry).toHaveAttribute("inputmode", "none");
    await expect(entry).not.toBeFocused();
    await padFits(page);
    await page.setViewportSize(UPRIGHT);
    await padFits(page);
    await page.setViewportSize(SIDEWAYS);
    const key = (name: string) => question.getByRole("button", { name, exact: true });
    await key("4").tap();
    await key("5").tap();
    await key("Letzte Ziffer löschen").tap();
    await key("2").tap();
    await expect(entry).toHaveValue("42");
    await key("Antworten").tap();
    await expect(question.getByRole("status")).toHaveText(/^Richtig!/);
    await expect(question).toBeHidden();
  });

  await test.step("the pedal drives the taken car on", async () => {
    await drawnNow(page);
    expect(await now(page)).toMatchObject({ mode: "car", quiz: { open: false, away: false } });
    const gas = await page.getByRole("button", { name: "Gaspedal", exact: true }).boundingBox();
    if (!gas) throw new Error("no gas pedal");
    const cdp = await page.context().newCDPSession(page);
    const finger = { id: 1, x: gas.x + gas.width / 2, y: gas.y + gas.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [finger] });
    await expect.poll(async () => (await now(page)).car.speed).toBeGreaterThan(1);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  });
  expect(errors).toEqual([]);
});
