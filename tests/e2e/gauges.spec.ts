// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-085, REQ-097, REQ-084: the words at the bars of the tank keep clear of the round dial and of
// every other part of the display, in each language, on low windows and at every text size.
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { spoken as de } from "../../src/text/de";
import { en } from "../../src/text/en";
import { spoken as hr } from "../../src/text/hr";
import { spoken as zh } from "../../src/text/zh";
import { TEXT_SIZES } from "../../src/ui/textSize";
import { HUD_PARTS, withoutPicture } from "./helpers/layout";
import { allLoaded, drawnSince, ticks } from "./helpers/simTime";
import { expect as baseExpect, test, type Page } from "./helpers/test";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

const PAIRS = [en, de.start, hr.start, zh.start].flatMap(({ boost, reload }) => [
  [boost.active, reload.busy] as const,
  [boost.empty, reload.busy] as const,
]);
const SIZES = [
  [932, 430],
  [844, 390],
  [667, 375],
  [1280, 720],
] as const;

/**
 * Every word that touches something, with both bars and with the reload alone, and how many words
 * stood beside a round dial. All in one go, so that the game writes nothing in between.
 */
const measure = (page: Page) =>
  page.evaluate(
    ([pairs, selector]) => {
      const dial = document.querySelector("#speedometer");
      const [boost, reload] = ["boost", "reload"].map((id) =>
        document.querySelector<HTMLElement>(`#gauges [data-gauge="${id}"]`),
      );
      const words = [boost, reload].map((bar) => bar?.querySelector("b"));
      const [first, second] = words;
      if (!dial || !boost || !reload || !first || !second) throw new Error("no bars");
      const found = new Set<string>();
      let beside = 0;
      const glass = dial.querySelector("circle.glass")?.getBoundingClientRect();
      const parts = [...document.querySelectorAll(selector)].filter(
        (part) =>
          !part.matches("#gauges, #speedometer") &&
          part.checkVisibility({ visibilityProperty: true }),
      );
      const before = [first.textContent, second.textContent, boost.hidden] as const;
      for (const alone of [false, true]) {
        boost.hidden = alone;
        for (const pair of pairs) {
          [first.textContent, second.textContent] = pair;
          for (const word of [first, second]) {
            const at = word.getBoundingClientRect();
            // The bars above the number alone have no room for a word.
            if (at.width === 0) continue;
            const bad = (what: string) =>
              found.add(`${word.textContent}${alone ? ", alone" : ""}: ${what}`);
            const hits = (other: DOMRect) =>
              at.left < other.right - 0.5 &&
              other.left < at.right - 0.5 &&
              at.top < other.bottom - 0.5 &&
              other.top < at.bottom - 0.5;
            if (glass && glass.width > 0) {
              beside += 1;
              const [x, y] = [glass.x + glass.width / 2, glass.y + glass.height / 2];
              const dx = Math.max(at.left - x, 0, x - at.right);
              const dy = Math.max(at.top - y, 0, y - at.bottom);
              // One pixel of the picture shows between them.
              if (Math.hypot(dx, dy) < glass.width / 2 + 1) bad("touches the dial");
            }
            for (const part of parts)
              if (hits(part.getBoundingClientRect())) bad(`on ${part.id || part.localName}`);
            for (const other of [boost, reload, word === first ? second : first])
              if (hits(other.getBoundingClientRect())) bad("on a bar or the other word");
            const [wide, high] = [innerWidth / 3, innerHeight / 3];
            if (hits(new DOMRect(wide, high, wide, high))) bad("in the middle");
            if (at.left < 0 || at.top < 0 || at.right > innerWidth || at.bottom > innerHeight)
              bad("off the screen");
          }
        }
      }
      [first.textContent, second.textContent, boost.hidden] = before;
      return { found: [...found], beside };
    },
    [PAIRS, HUD_PARTS] as const,
  );

for (const touch of [true, false])
  test.describe(touch ? "with fingers" : "with a keyboard", () => {
    test.use({ viewport: { width: 932, height: 430 }, hasTouch: touch, isMobile: touch });

    test(`REQ-085 REQ-097 no word at the bars touches the dial or another part ${touch ? "on a phone" : "on a desktop"}`, async ({
      page,
    }, info) => {
      test.setTimeout(400_000);
      await withoutPicture(page);
      await page.addInitScript((key) => {
        localStorage.setItem(key, "tank");
      }, VEHICLE_STORAGE_KEY);
      await page.goto("./?teleport&volume=0");
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
      await allLoaded(page);
      if (touch) await page.locator('[data-touch-button="enterCar"]').tap();
      else await page.keyboard.press("KeyF");
      await expect(page.locator('#gauges [data-gauge="reload"]')).toBeVisible();

      let beside = 0;
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        let last = "";
        for (const size of TEXT_SIZES) {
          await page
            .locator(`input[name="textSize"][value="${size}"]`)
            .evaluate((input) => (input as HTMLInputElement).click());
          const shown = await page.evaluate(() => document.documentElement.style.fontSize);
          // The window has no room for a larger text.
          if (size > 100 && shown === last) break;
          last = shown;
          await drawnSince(page, (await ticks(page)) + 2);
          const at = `${width} x ${height} at ${size} %`;
          await expect
            .poll(async () => (await measure(page)).found, { message: at, timeout: 10_000 })
            .toEqual([]);
          beside += (await measure(page)).beside;
          if (width === 932)
            await page.screenshot({ path: info.outputPath(`tank-${size}.png`), timeout: 60_000 });
        }
      }
      // Eight pairs and eight times the reload alone, at most of the sizes.
      expect(beside).toBeGreaterThan(200);
    });
  });
