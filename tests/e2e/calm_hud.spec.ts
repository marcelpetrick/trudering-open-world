// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079, A-82: a calm display. In play only the street, the errand, the maps and what matters now
// are on the screen, no part of it covers another one, and none reaches into the middle third.
import { expect, test, type Page } from "./helpers/test";
import {
  HUD_PARTS,
  fill,
  inTheMiddle,
  outsideScreen,
  overlappingPairs,
  shownParts,
  withoutPicture,
} from "./helpers/layout";

test.beforeEach(({ page }) => withoutPicture(page));

/** Without a size the page starts as for a new player, with the small box (REQ-029). */
async function load(page: Page, details?: "off" | "large") {
  if (details)
    await page.addInitScript(
      (size) => window.localStorage.setItem("trudering-open-world.fps-box", size),
      details,
    );
  await page.goto("./?volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
}

/** The parts that a player sees; the texts for screen readers alone are 1 px wide. */
const seenParts = async (page: Page) =>
  (await shownParts(page, HUD_PARTS)).filter(({ box }) => box.width > 1 && box.height > 1);
const names = async (page: Page) => (await seenParts(page)).map(({ name }) => name);

/** The next touch brings the layout for fingers back after a key. */
const touchAgain = (page: Page) =>
  page.evaluate(() => {
    for (const type of ["pointerdown", "pointerup"])
      window.dispatchEvent(new PointerEvent(type, { pointerType: "touch" }));
  });

/** Many systems have no condensed letters. These are as wide as Arial, and all test machines have them. */
const wideLetters = (page: Page) =>
  page.addStyleTag({ content: '#street { font-family: "Liberation Sans" !important; }' });

async function choose(page: Page, size: number, touch: boolean) {
  await page.keyboard.press("KeyO");
  const options = page.getByRole("dialog", { name: "Options" });
  await options.locator(`input[name="textSize"][value="${size}"]`).evaluate((input) => {
    (input as HTMLInputElement).click();
  });
  await page.keyboard.press("Escape");
  await expect(options).toBeHidden();
  if (touch) await touchAgain(page);
}

/** The bar shows for a damaged car alone. */
const damage = (page: Page) =>
  page.locator("#car-health").evaluate((bar) => {
    bar.classList.remove("whole");
    bar.style.setProperty("display", "flex", "important");
  });

const POLICE = "Police: Please stop!";
const EVERYWHERE = {
  // The longest name of the map, and the longest errand.
  "#street": "Großfriedrichsburger Straße",
  "#mission p": "Buy bread at Discount-Bäckerei Ratschiller and bring it home.",
  "#police-banner": POLICE,
};
const ON_FOOT = {
  ...EVERYWHERE,
  "#ticket": "",
  "#jump-notice": "",
  "#door-hint": "Press E to go into the house",
  "#call-hint": "The car cannot come while you are in a building.",
};
const IN_CAR = {
  ...EVERYWHERE,
  "#ticket": "Ticket: 157 km/h, 50 allowed",
  "#jump-notice": "Jump: 12.3 m in 1.5 s · longest: 23.4 m in 2.1 s",
  "#load-notice": "Paint balloons",
  "#bus-notice": "Stop completely to let people on and off.",
  "#door-hint": "",
  "#call-hint": "",
};
/** The notes that show, from the top. */
const notices = async (page: Page) =>
  (await seenParts(page))
    .filter(({ name }) => /^ticket$|-(banner|notice|hint)$/.test(name) && name !== "key-hint")
    .sort((a, b) => a.box.y - b.box.y)
    .map(({ name }) => name);

/** At each window size and text size: nothing overlaps, leaves the screen or covers the middle. */
async function expectCalm(
  page: Page,
  what: string,
  sizes: readonly (readonly [number, number])[],
  texts: readonly number[],
  shown: Readonly<Record<string, string>>,
  touch = false,
) {
  for (const text of texts) {
    await choose(page, text, touch);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await fill(page, shown);
      await expect
        .poll(
          async () => {
            const parts = await seenParts(page);
            return {
              pairs: overlappingPairs(parts),
              outside: outsideScreen(page, parts),
              middle: inTheMiddle(page, parts),
            };
          },
          { message: `${what}, ${width} x ${height} at ${text} %`, timeout: 20_000 },
        )
        .toEqual({ pairs: [], outside: [], middle: [] });
      // The police always stay, and the next notes: at most three, and two for fingers.
      const lane = await notices(page);
      expect(lane[0]).toBe("police-banner");
      expect(lane.length).toBeGreaterThanOrEqual(2);
      expect(lane.length).toBeLessThanOrEqual(touch ? 2 : 3);
    }
  }
}

const DESKTOPS = [
  [1280, 720],
  [1920, 1080],
  [640, 480],
  [800, 600],
  // The two places where the police banner stood on the minimap (review of 2026-12-25).
  [800, 641],
  [640, 720],
  [1000, 500],
  // Low ones, where three notices would reach into the middle.
  [640, 360],
  [720, 400],
] as const;

test("REQ-079 on a desktop no part covers the middle or another part, at 100 to 200 %", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await load(page, "large");
  await expect(page.locator("#mission")).toBeVisible({ timeout: 60_000 });
  await expectCalm(page, "on foot", DESKTOPS, [100, 125, 150, 200], ON_FOOT);
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await damage(page);
  await expectCalm(page, "in the car", DESKTOPS, [100, 125, 150, 200], IN_CAR);
  await choose(page, 100, false);
  // A long name takes two lines, without an empty line above it.
  await page.setViewportSize({ width: 640, height: 480 });
  const [height, rows] = await page.locator("#street").evaluate((sign) => {
    const text = document.createRange();
    text.selectNodeContents(sign);
    const line = parseFloat(getComputedStyle(sign).lineHeight);
    return [sign.getBoundingClientRect().height / line, text.getClientRects().length] as const;
  });
  // Two lines, or three in the wide letters of some systems.
  expect(rows).toBeGreaterThan(1);
  expect(height).toBeLessThan(rows + 1);
  // A window with the room shows three of the five, a low one the police and one more.
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(() => notices(page)).toEqual(["police-banner", "ticket", "jump-notice"]);
  await page.setViewportSize({ width: 640, height: 360 });
  await expect.poll(() => notices(page)).toEqual(["police-banner", "ticket"]);
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(await names(page)).toEqual(
    expect.arrayContaining(["street", "car-health", "minimap", "speedometer", "fps", "footer"]),
  );
});

test("REQ-016 the sign with the street name cuts no word in a small window", async ({ page }) => {
  await load(page);
  await wideLetters(page);
  // The longest words of the map.
  const names = ["Heimgartenstraße", "Matterhornstraße", "Schwarzspechtstraße"];
  for (const text of [100, 200]) {
    await choose(page, text, false);
    for (const [width, height] of [
      [640, 360],
      [640, 480],
      [720, 400],
      [800, 600],
    ] as const) {
      await page.setViewportSize({ width, height });
      const rows = await page.locator("#street").evaluate((sign, all) => {
        // The game writes the name again only when it changes, so the old one comes back.
        const before = sign.textContent;
        const counts = all.map((name) => {
          sign.textContent = name;
          const letters = document.createRange();
          letters.selectNodeContents(sign);
          return letters.getClientRects().length;
        });
        sign.textContent = before;
        return counts;
      }, names);
      expect(rows, `${width} x ${height} at ${text} %`).toEqual([1, 1, 1]);
    }
  }
});

test.describe("a narrow touch screen", () => {
  test.use({
    viewport: { width: 320, height: 568 },
    ...{ hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  });

  test("REQ-016 the sign with the street name cuts no word, without and with the map", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await load(page);
    await wideLetters(page);
    /** The words of the longest names that do not stand on one line, at each size of the screen. */
    const cutWords = async () => {
      const cut: string[] = [];
      for (const [width, height] of [
        [320, 300],
        [320, 568],
        [360, 320],
        [360, 640],
        [400, 360],
        [401, 360],
        [440, 360],
        [480, 320],
        [520, 360],
        [521, 360],
        [640, 320],
        [390, 844],
        [768, 1024],
      ] as const) {
        await page.setViewportSize({ width, height });
        const words = await page.locator("#street").evaluate((sign) => {
          // The game writes the name again only when it changes, so the old one comes back.
          const before = sign.textContent;
          const found = ["Großfriedrichsburger Straße", "Schwarzspechtstraße"].flatMap((name) => {
            sign.textContent = name;
            const letters = document.createRange();
            const text = sign.firstChild as Text;
            let at = 0;
            return name.split(" ").filter((word) => {
              letters.setStart(text, at);
              letters.setEnd(text, at + word.length);
              at += word.length + 1;
              return letters.getClientRects().length > 1;
            });
          });
          sign.textContent = before;
          return found;
        });
        cut.push(...words.map((word) => `${width} x ${height}: ${word}`));
        await expect
          .poll(async () => {
            const parts = await shownParts(page, "#street, .touch-controls :is(button, summary)");
            return overlappingPairs(parts).filter((pair) => pair.includes("street"));
          })
          .toEqual([]);
      }
      return cut;
    };
    const languages = ["en", "de", "hr", "zh"];
    for (const map of ["without", "with"]) {
      if (map === "with") {
        await page.locator("#minimap-button").tap();
        await expect(page.locator("#minimap")).toBeVisible();
      }
      for (const [language, text] of [
        ...languages.map((one) => [one, 100] as const),
        ...[150, 200].map((size) => ["en", size] as const),
      ]) {
        await page.keyboard.press("KeyO");
        for (const [name, value] of [
          ["language", language],
          ["textSize", text],
        ] as const)
          await page
            .locator(`dialog[open] input[name="${name}"][value="${value}"]`)
            .evaluate((input) => (input as HTMLInputElement).click());
        await page.keyboard.press("Escape");
        await touchAgain(page);
        await expect(page.locator("body")).toHaveClass(/touch-active/);
        expect(await cutWords(), `${map} the map, ${language}, ${text} %`).toEqual([]);
      }
    }
  });
});

for (const device of [
  {
    name: "a phone",
    sizes: [
      [390, 844],
      [844, 390],
      [375, 553],
      [360, 640],
      [667, 375],
      [640, 320],
    ],
    texts: [100, 125],
  },
  {
    name: "a tablet",
    sizes: [
      [834, 1194],
      [1194, 834],
    ],
    texts: [100, 150, 200],
  },
] as const) {
  test.describe(device.name, () => {
    const [[width, height]] = device.sizes;
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

    test(`REQ-079 on ${device.name} no part covers the middle or another part`, async ({
      page,
    }) => {
      test.setTimeout(600_000);
      await load(page);
      await expect(page.locator("#mission")).toBeVisible({ timeout: 60_000 });
      // Far from the car there is one button more.
      await page.addStyleTag({
        content: "[data-touch-button=callCar] { display: grid !important; }",
      });
      await expectCalm(page, "on foot", device.sizes, device.texts, ON_FOOT, true);
      await page.setViewportSize({ width, height });
      await page.locator('[data-touch-button="enterCar"]').tap();
      await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
      await damage(page);
      await expectCalm(page, "in the car", device.sizes, device.texts, IN_CAR, true);
      await page.getByRole("button", { name: "Map", exact: true }).tap();
      await expect(page.locator("#minimap")).toBeVisible();
      await expectCalm(page, "with the map", device.sizes, device.texts, IN_CAR, true);
    });

    test(`REQ-029 REQ-079 ${device.name} shows the frame rate and the credit, and no keys`, async ({
      page,
    }) => {
      await load(page);
      const shown = await names(page);
      expect(shown).toEqual(expect.arrayContaining(["street", "footer", "fps"]));
      for (const name of ["h1", "mode", "key-hint"]) expect(shown).not.toContain(name);
      await expect(page.locator(".help-hint")).toBeHidden();
      await expect(page.locator("#credit")).toBeInViewport({ ratio: 1 });
    });

    test(`REQ-009 on ${device.name} a thumb on the credit plays on, and Help has its links`, async ({
      page,
    }) => {
      await load(page);
      const links = await page.locator("#credit a").evaluateAll((all) =>
        all.map((link) => {
          const { left, top, width, height } = link.getClientRects()[0] as DOMRect;
          const hit = document.elementFromPoint(left + width / 2, top + height / 2);
          return { url: (link as HTMLAnchorElement).href, hit: hit?.tagName };
        }),
      );
      expect(links.map(({ hit }) => hit)).toEqual(["CANVAS", "CANVAS", "CANVAS"]);
      await page.getByRole("button", { name: "Help", exact: true }).tap();
      await page.getByRole("button", { name: "Sources and licences" }).tap();
      const sources = page.getByRole("dialog", { name: "Sources and licences" });
      await expect(sources).toBeVisible();
      const found = await sources
        .locator("a")
        .evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
      expect(found).toEqual(expect.arrayContaining(links.map(({ url }) => url)));
      const map = sources.locator('a[href="https://www.openstreetmap.org/copyright"]').first();
      await map.scrollIntoViewIfNeeded();
      // Nothing lies over it: a tap would open it.
      await map.tap({ trial: true });
    });
  });
}

test("REQ-029 REQ-079 a player who turned the frame rate off sees neither it nor the title", async ({
  page,
}) => {
  await load(page, "off");
  await expect(page.locator("#mission")).toBeVisible({ timeout: 60_000 });
  await fill(page, {});
  expect((await names(page)).sort()).toEqual([
    "footer",
    "key-hint",
    "minimap",
    "mission",
    "street",
  ]);
});

test("REQ-029 REQ-079 a new player sees the street, the errand, the maps and the frame rate, and the first keys until they were used", async ({
  page,
}) => {
  await load(page);
  await expect(page.locator("#mission")).toBeVisible({ timeout: 60_000 });
  const keys = page.locator("#key-hint");
  const line = "WASD walk · Shift run · drag to look · F car";
  await expect(keys).toHaveText(line);
  // The time to look at it: it goes for good when the player has walked and run.
  await fill(page, {});
  expect((await names(page)).sort()).toEqual([
    "footer",
    "fps",
    "key-hint",
    "minimap",
    "mission",
    "street",
  ]);
  for (const key of ["KeyW", "ShiftLeft"]) await page.keyboard.press(key);
  // The line goes by itself after 10 s, so a longer wait would pass without the keys.
  await expect(keys).toBeHidden({ timeout: 5_000 });
  await expect(page.locator(".help-hint")).toHaveText("H help");
  await expect(page.locator(".help-hint")).toBeVisible();
  await page.keyboard.press("KeyF");
  await expect(keys).toHaveText("W/S drive · A/D steer · Space handbrake · F leave");
  await expect(keys).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
  // As above: a line that shows again must not have the time to go by itself.
  await expect(keys).toBeHidden({ timeout: 5_000 });
});

test("REQ-009 the credit and the version are on the screen without a click", async ({ page }) => {
  await load(page);
  const credit = page.locator("#credit");
  await expect(credit).toHaveText(
    /^\s*Datenquelle: Bayerische Vermessungsverwaltung –\s+www\.geodaten\.bayern\.de,\s+CC BY 4\.0, verändert\s+\(changed\) ·\s+© OpenStreetMap contributors \(ODbL\)\s*$/,
  );
  await expect(credit).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#version")).toBeInViewport({ ratio: 1 });
  // Small is fine, but a player must be able to read it.
  const size = await credit.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  expect(size).toBeGreaterThanOrEqual(10);
  // The wording of the licences stays; our own note follows the language (REQ-084).
  const note = credit.locator("[data-text]");
  for (const [language, words] of [
    ["hr", "(izmijenjeno)"],
    ["zh", "（已修改）"],
    ["de", ""],
  ] as const) {
    await page.keyboard.press("KeyO");
    await page
      .locator(`dialog[open] input[name="language"][value="${language}"]`)
      .evaluate((input) => (input as HTMLInputElement).click());
    if (words) await expect(note).toHaveText(words);
    await expect(note).toBeVisible({ visible: words !== "" });
    await expect(credit).toContainText("verändert");
    await page.keyboard.press("Escape");
    await expect(credit).toBeInViewport({ ratio: 1 });
  }
});

test("REQ-064 REQ-030 without the dial the speed and the repair show as text", async ({ page }) => {
  await load(page);
  await page.keyboard.press("KeyF");
  await expect(page.locator("#speedometer")).toBeVisible({ timeout: 60_000 });
  expect(await names(page)).not.toContain("mode");
  await page.keyboard.down("KeyR");
  await expect.poll(() => names(page)).toContain("mode");
  await page.keyboard.up("KeyR");
  await expect.poll(() => names(page)).not.toContain("mode");
  await page.keyboard.press("KeyO");
  await page.getByRole("dialog", { name: "Options" }).getByText("Speedometer").click();
  await page.keyboard.press("Escape");
  await expect.poll(() => names(page)).toContain("mode");
});

test.describe("a player who asked for less motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("REQ-079 the line of keys goes at once, without a fade", async ({ page }) => {
    await load(page);
    const time = () =>
      page.locator("#key-hint").evaluate((line) => getComputedStyle(line).transitionDuration);
    expect(await time()).toBe("0s");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    expect(await time()).not.toBe("0s");
  });
});
