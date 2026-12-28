// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-085: the boost of a vehicle: Shift from a full bar to an empty one and back, and the touch
// button of the tank, whose two bars cover nothing on a phone. The times count in steps of the game.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { spoken as de } from "../../src/text/de";
import { en } from "../../src/text/en";
import { spoken as hr } from "../../src/text/hr";
import { spoken as zh } from "../../src/text/zh";
import {
  HUD_PARTS,
  inTheMiddle,
  outsideScreen,
  overlappingPairs,
  shownParts,
  withoutPicture,
} from "./helpers/layout";
import { allLoaded, drawnNow, drawnSince, ticks, ticksPassed } from "./helpers/simTime";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

const barOf = (page: Page) =>
  page.getByRole("meter", { name: en.boost.charge, exact: true, includeHidden: true });
const speed = (page: Page) => page.evaluate(() => window.__game?.car.speed ?? NaN);

async function load(page: Page, vehicle: string) {
  await withoutPicture(page);
  await page.addInitScript(([key, id]) => localStorage.setItem(key, id), [
    VEHICLE_STORAGE_KEY,
    vehicle,
  ] as const);
  await page.goto("./?teleport&volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  // While the late parts load, a slow machine can draw no picture for the 5 s of a whole boost.
  await allLoaded(page);
}

/** Puts the car back to where it was at the first call, at rest; once, or in each picture. */
const pin = (page: Page, always: boolean) =>
  page.evaluate((always) => {
    const store = window as unknown as {
      __at?: { x: number; z: number; heading: number };
      __pinned?: boolean;
      __teleport: (who: "car", x: number, z: number, heading: number) => void;
    };
    const { x = 0, z = 0, heading = 0 } = window.__game?.car ?? {};
    const at = (store.__at ??= { x, z, heading });
    store.__pinned = always;
    const again = () => {
      store.__teleport("car", at.x, at.z, at.heading);
      if (store.__pinned) requestAnimationFrame(again);
    };
    again();
  }, always);

/** The mean acceleration (m/s²) of the next 45 steps or some more. */
async function acceleration(page: Page) {
  const read = () =>
    page.evaluate(() => {
      const game = window.__game;
      if (!game) throw new Error("no game");
      return { tick: game.ticks, speed: game.car.speed };
    });
  await expect.poll(() => speed(page)).toBeGreaterThan(0.5);
  const from = await read();
  await ticksPassed(page, from.tick, 45);
  const to = await read();
  return ((to.speed - from.speed) * 60) / (to.tick - from.tick);
}

interface Seen {
  readonly tick: number;
  readonly percent: number;
  readonly word: string;
}
/** Notes everything that the bar shows from now on, with the step of the game. */
const watch = (page: Page) =>
  barOf(page).evaluate((bar) => {
    const seen: Seen[] = [];
    Object.assign(window, { __seen: seen });
    const note = () => {
      const [percent, word] = ["aria-valuenow", "aria-valuetext"].map((name) =>
        bar.getAttribute(name),
      );
      seen.push({ tick: window.__game?.ticks ?? NaN, percent: Number(percent), word: word ?? "" });
    };
    note();
    new MutationObserver(note).observe(bar, { attributes: true });
  });
const seenBy = (page: Page) =>
  page.evaluate(() => (window as unknown as { __seen: readonly Seen[] }).__seen);

test("REQ-085 Shift accelerates harder, empties the bar in 5 s, and it is full again after 20 s", async ({
  page,
}, info) => {
  test.setTimeout(400_000);
  await load(page, "hatchback");
  await expect(barOf(page)).toBeHidden();
  await page.keyboard.press("KeyF");
  await expect(barOf(page)).toBeVisible();
  await expect(barOf(page)).toHaveAttribute("aria-valuenow", "100");
  await expect(barOf(page)).toHaveText("");

  await pin(page, false);
  await page.keyboard.down("KeyW");
  const normal = await acceleration(page);
  await page.keyboard.up("KeyW");
  await expect(barOf(page)).toHaveAttribute("aria-valuenow", "100");

  // The gas is down before, so that the boost runs from the press on.
  await pin(page, false);
  await watch(page);
  await page.keyboard.down("KeyW");
  await page.keyboard.down("ShiftLeft");
  const boosted = await acceleration(page);
  // The tyres hold about 2.7 times the normal acceleration at this speed.
  expect(normal).toBeGreaterThan(2);
  expect(boosted / normal).toBeGreaterThan(1.8);
  await expect(barOf(page)).toHaveText(en.boost.active);
  await page.screenshot({ path: info.outputPath("active.png"), timeout: 60_000 });

  // 5 s with a boost need a longer street than there is, so the car stays at its place.
  await pin(page, true);
  await expect(barOf(page)).toHaveText(en.boost.empty);
  // The key is still down: the charge comes back, but no new boost starts.
  await ticksPassed(page, await ticks(page), 200);
  await expect(barOf(page)).toHaveText(en.boost.empty);
  await page.keyboard.up("ShiftLeft");
  await expect(barOf(page)).toHaveText("");
  await page.keyboard.up("KeyW");
  await expect(barOf(page)).toHaveAttribute("aria-valuenow", "100", { timeout: 120_000 });

  const seen = await seenBy(page);
  const first = (fits: (one: Seen) => boolean) => {
    const found = seen.find(fits);
    if (!found) throw new Error(`not seen: ${JSON.stringify(seen)}`);
    return found;
  };
  const runs = first(({ word }) => word === en.boost.active);
  const empty = first(({ word }) => word === en.boost.empty);
  const again = first(({ tick, percent }) => tick > empty.tick && percent === 100);
  expect(empty.percent).toBeLessThan(10);
  // A late picture shows a change some steps after it. The unit tests count the exact steps.
  expect(Math.abs(empty.tick - runs.tick - 300)).toBeLessThan(100);
  expect(Math.abs(again.tick - empty.tick - 1190)).toBeLessThan(100);
  const falling = seen.filter(({ tick }) => tick >= runs.tick && tick < empty.tick);
  expect(falling.map(({ percent }) => percent)).toEqual(
    falling.map(({ percent }) => percent).toSorted((a, b) => b - a),
  );

  await page.keyboard.press("KeyF");
  await expect(barOf(page)).toBeHidden();
});

const LANGUAGES = [en, de.start, hr.start, zh.start];
const WORDS = LANGUAGES.flatMap(({ boost }) => [boost.name, boost.active, boost.empty]);

/**
 * What is wrong with the words of the two bars, in each language: one that is small or stands on its
 * side, that lies on the scale of the dial, on a bar or on the other word, that reaches into the
 * middle (REQ-079) or leaves the screen. All in one go, so that the game writes nothing in between.
 */
const badWords = (page: Page) =>
  page.evaluate(
    (pairs) => {
      const [dial, box] = ["#speedometer", "#gauges"].map((one) => document.querySelector(one));
      const bars = [...(box?.children ?? [])] as HTMLElement[];
      // By name: the order of the bars goes by which part of the game loads first.
      const [boost, reload] = ["boost", "reload"].map((id) =>
        document.querySelector<HTMLElement>(`#gauges [data-gauge="${id}"] b`),
      );
      if (!dial || !boost || !reload) return ["no dial or not two bars"];
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const found = new Set<string>();
      const round = dial.getBoundingClientRect();
      const [x, y] = [round.x + round.width / 2, round.y + round.height / 2];
      for (const pair of pairs) {
        const before = [boost.textContent, reload.textContent];
        [boost.textContent, reload.textContent] = pair;
        const boxes = [boost, reload].map((word) => word.getBoundingClientRect());
        for (const [i, word] of [boost, reload].entries()) {
          const at = boxes[i] as DOMRect;
          // The bars above the number alone have no room for it.
          if (at.width === 0) continue;
          const bad = (what: string) => found.add(`${word.textContent}: ${what}`);
          if (parseFloat(getComputedStyle(word).fontSize) < 0.75 * rem) bad("small");
          if (at.height > at.width) bad("on its side");
          const [dx, dy] = [
            Math.max(at.left - x, 0, x - at.right),
            Math.max(at.top - y, 0, y - at.bottom),
          ];
          // The marks of the scale end at 0.87 of the radius.
          if (Math.hypot(dx, dy) < 0.87 * (round.width / 2)) bad("on the scale");
          const hits = (other: DOMRect) =>
            at.left < other.right - 0.5 &&
            other.left < at.right - 0.5 &&
            at.top < other.bottom - 0.5 &&
            other.top < at.bottom - 0.5;
          if (bars.some((bar) => hits(bar.getBoundingClientRect()))) bad("on a bar");
          if (hits(boxes[1 - i] as DOMRect)) bad("on the other word");
          const [wide, high] = [innerWidth / 3, innerHeight / 3];
          if (hits(new DOMRect(wide, high, wide, high))) bad("in the middle");
          if (at.left < 0 || at.top < 0 || at.right > innerWidth || at.bottom > innerHeight)
            bad("off the screen");
        }
        [boost.textContent, reload.textContent] = before as [string, string];
      }
      return [...found];
    },
    LANGUAGES.flatMap(({ boost, reload }) => [
      [boost.active, reload.busy] as const,
      [boost.empty, reload.busy] as const,
    ]),
  );

test("REQ-085 REQ-097 REQ-079 the words of the bars lie flat beside the dial, in each language", async ({
  page,
}, info) => {
  test.setTimeout(400_000);
  await load(page, "tank");
  await page.keyboard.press("KeyF");
  await expect(barOf(page)).toBeVisible();
  for (const [width, height, text] of [
    [1280, 720, 100],
    [800, 600, 100],
    [640, 480, 100],
    [1280, 960, 200],
    [1920, 1080, 175],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.keyboard.press("KeyO");
    const options = page.getByRole("dialog", { name: "Options" });
    await options
      .locator(`input[name="textSize"][value="${text}"]`)
      .evaluate((input) => (input as HTMLInputElement).click());
    await page.keyboard.press("Escape");
    await expect(options).toBeHidden();
    await drawnSince(page, (await ticks(page)) + 2);
    await expect.poll(() => badWords(page), { message: `${width} x ${height}` }).toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.screenshot({ path: info.outputPath("tank.png"), timeout: 60_000 });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("REQ-085 REQ-015 the touch button alone drives the tank with a boost, and the bars cover nothing", async ({
    page,
  }, info) => {
    test.setTimeout(400_000);
    await load(page, "tank");
    await page.locator('[data-touch-button="enterCar"]').tap();
    const button = page.locator('[data-touch-button="boost"]');
    await expect(button).toHaveText(en.boost.name);
    await expect(barOf(page)).toBeVisible();

    const box = await button.boundingBox();
    if (!box) throw new Error("no button");
    const cdp = await page.context().newCDPSession(page);
    const finger = { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = (type: "touchStart" | "touchEnd") =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [finger] });
    await touch("touchStart");
    // The tank alone has 1 m/s² at most.
    expect(await acceleration(page)).toBeGreaterThan(2.5);
    await pin(page, true);
    // Without a picture during the 5 s nobody sees the word, so the finger then presses once more.
    await expect
      .poll(
        async () => {
          const word = await button.textContent();
          if (word === en.boost.empty) {
            await touch("touchEnd");
            await expect(barOf(page)).toHaveAttribute("aria-valuenow", "100", {
              timeout: 120_000,
            });
            await touch("touchStart");
          }
          return word;
        },
        { timeout: 180_000 },
      )
      .toBe(en.boost.active);
    await expect(button).toHaveAttribute("aria-label", en.boost.name);
    await expect(button).toHaveText(en.boost.empty);
    await drawnNow(page);
    await page.screenshot({ path: info.outputPath("empty.png"), timeout: 60_000 });
    await touch("touchEnd");
    await expect(button).toHaveText(en.boost.name);

    for (const [width, height] of [
      [390, 844],
      [360, 640],
      [375, 553],
      [844, 390],
      [667, 375],
      [640, 360],
    ] as const) {
      const at = `${width} x ${height}`;
      await page.setViewportSize({ width, height });
      await drawnSince(page, (await ticks(page)) + 2);
      await expect
        .poll(
          async () => {
            const parts = await shownParts(page, HUD_PARTS);
            const bars = parts.filter(({ name }) => name === "gauges");
            return {
              bars: bars.length,
              pairs: overlappingPairs(parts).filter((pair) => pair.includes("gauges")),
              outside: outsideScreen(page, bars),
              middle: inTheMiddle(page, bars),
            };
          },
          { message: at },
        )
        .toEqual({ bars: 1, pairs: [], outside: [], middle: [] });
      expect(await badWords(page), at).toEqual([]);
      // The game writes the word only when it changes, so it does not write in between.
      const cut = await button.evaluate((node, words) => {
        const before = node.textContent;
        const cut = words.filter((word) => {
          node.textContent = word;
          return node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight;
        });
        node.textContent = before;
        return cut;
      }, WORDS);
      expect(cut, at).toEqual([]);
    }
  });

  test("REQ-085 REQ-093 the touch button takes the bicycle past 22 km/h, and it rolls back", async ({
    page,
  }, info) => {
    test.setTimeout(400_000);
    await load(page, "bicycle");
    await page.locator('[data-touch-button="enterCar"]').tap();
    const button = page.locator('[data-touch-button="boost"]');
    await expect(button).toHaveText(en.boost.name);
    await expect(barOf(page)).toBeVisible();
    for (const [width, height] of [
      [844, 390],
      [640, 360],
      [360, 640],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await drawnSince(page, (await ticks(page)) + 2);
      await expect
        .poll(
          async () => {
            const parts = await shownParts(page, HUD_PARTS);
            const own = parts.filter(({ name }) => [en.boost.name, "gauges"].includes(name));
            return {
              own: own.length,
              pairs: overlappingPairs(parts).filter((pair) =>
                own.some(({ name }) => pair.includes(name)),
              ),
              outside: outsideScreen(page, own),
              middle: inTheMiddle(page, own),
            };
          },
          { message: `${width} x ${height}` },
        )
        .toEqual({ own: 2, pairs: [], outside: [], middle: [] });
      await page.screenshot({ path: info.outputPath(`bicycle-${width}.png`), timeout: 60_000 });
    }

    const box = await button.boundingBox();
    if (!box) throw new Error("no button");
    const cdp = await page.context().newCDPSession(page);
    const finger = { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [finger] });
    // Faster than the rider alone, whose limit is 22 km/h (6.1 m/s).
    await expect.poll(() => speed(page), { intervals: [50] }).toBeGreaterThan(6.4);
    await page.screenshot({ path: info.outputPath("bicycle-boost.png"), timeout: 60_000 });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [finger] });
    await expect(button).toHaveText(en.boost.name);
    await expect.poll(() => speed(page), { timeout: 120_000 }).toBeLessThanOrEqual(22 / 3.6);
  });
});
