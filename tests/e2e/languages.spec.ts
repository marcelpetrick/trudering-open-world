// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: the game in English, Croatian, Chinese and German: a journey in each language without an
// English word that is left, the option for it by mouse, keyboard and finger, a language that does
// not load, and texts that fit in every dialog and on the display.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { LANGUAGE_KEY } from "../../src/text/choice";
import { en } from "../../src/text/en";
import { enMenus } from "../../src/text/enMenus";
import { spoken as de } from "../../src/text/de";
import { spoken as hr } from "../../src/text/hr";
import type { MenuTexts, Texts } from "../../src/text/language";
import { spoken as zh } from "../../src/text/zh";
import { RELEASES } from "../../src/ui/releases";
import {
  HUD_PARTS,
  fill,
  inTheMiddle,
  outsideScreen,
  overlappingPairs,
  shownParts,
  withoutPicture,
} from "./helpers/layout";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

interface Tongue {
  readonly start: Texts;
  readonly menus: MenuTexts;
  /** Of the page, and in the options. */
  readonly tag: string;
  readonly name: string;
  /** What the page says before its program is there. */
  readonly loading: string;
}
const menusOf = (menus: MenuTexts | undefined) => {
  if (!menus) throw new Error("no menus");
  return menus;
};
const TONGUES = {
  en: {
    ...{ start: en, menus: enMenus, tag: "en", name: "English" },
    loading: "Loading Turnerschule…",
  },
  hr: {
    ...{ start: hr.start, menus: menusOf(hr.menus), tag: "hr", name: "Hrvatski" },
    loading: "Učitava se Turnerschule…",
  },
  zh: {
    ...{ start: zh.start, menus: menusOf(zh.menus), tag: "zh-Hans" },
    ...{ name: "中文（简体）", loading: "正在载入 Turnerschule…" },
  },
  de: {
    ...{ start: de.start, menus: menusOf(de.menus), tag: "de", name: "Deutsch" },
    loading: "Turnerschule wird geladen …",
  },
} as const satisfies Record<string, Tongue>;

/** The sentence with the standard key of the errands and the doors. */
const withKey = (text: string) => text.replace("{use}", "E");
const pageLanguage = (page: Page) => page.evaluate(() => document.documentElement.lang);
const mode = (page: Page) => page.evaluate(() => window.__game?.mode);

/** The technical details take room on the display, so the tests of the layout show them. */
const withDetails = (page: Page, size: "small" | "large") =>
  page.addInitScript((size) => {
    window.localStorage.setItem("trudering-open-world.fps-box", size);
  }, size);

async function load(page: Page, search = "") {
  await page.goto(`./?volume=0${search}`);
  await ready(page);
}
async function ready(page: Page) {
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
  await expect(page.locator("#mission")).toBeVisible();
}

/** Every dialog with its key; Sources has none. */
const dialogsOf = ({ start, menus }: Tongue) =>
  [
    ["KeyH", menus.help.title],
    ["KeyI", menus.about.title],
    ["KeyO", menus.options.title],
    ["KeyL", menus.news.title],
    ["KeyG", menus.vehicles.title],
    ["KeyM", start.map.title],
    ["", menus.sources.title],
  ] as const;
const dialogOf = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

/** Opens each dialog in turn, by its name in the language. */
async function eachDialog(page: Page, tongue: Tongue, look: (name: string) => Promise<void>) {
  for (const [key, name] of dialogsOf(tongue)) {
    if (key) await page.keyboard.press(key);
    else await page.locator("#sources-button").dispatchEvent("click");
    await expect(dialogOf(page, name)).toBeVisible();
    await look(name);
    await page.keyboard.press("Escape");
    await expect(dialogOf(page, name)).toBeHidden();
  }
}

/** Every word of the texts, without the values that go into them. */
function wordsOf(texts: unknown): string[] {
  if (typeof texts === "string") return lettersOf(texts);
  if (typeof texts === "function")
    return [...String(texts).matchAll(/"([^"]*)"|`([^`]*)`/g)].flatMap(([, text, pattern]) =>
      lettersOf((text ?? pattern ?? "").replaceAll(/\$\{[^}]*\}/g, " ")),
    );
  return Object.values(texts as object).flatMap(wordsOf);
}
const lettersOf = (text: string) =>
  text
    // The place of a key is no word.
    .replaceAll(/\{\w+\}/g, " ")
    .replaceAll("\u00ad", "")
    .toLowerCase()
    .match(/\p{Script=Latin}{2,}/gu) ?? [];
const ENGLISH = new Set(wordsOf([en, enMenus]));
/** The release notes in the other languages. A word such as the German "her" is English too. */
const NOTES = new Set(RELEASES.flatMap(({ texts = {} }) => Object.values(texts).flat()));

/**
 * The English words on the page that no text of the language has: in every dialog, open or not, on
 * the display and in the names for screen readers. A part in a language of its own is no fault, such
 * as the credit and the release notes.
 */
async function englishLeft(page: Page, { start, menus }: Tongue): Promise<string[]> {
  const own = new Set(wordsOf([start, menus]));
  const texts = await page.evaluate(() => {
    const { lang } = document.documentElement;
    const found: string[] = [];
    for (const element of document.querySelectorAll("body, body *")) {
      if (element.matches("script, style")) continue;
      if (element.closest("[lang]")?.getAttribute("lang") !== lang) continue;
      const names = ["aria-label", "title", "alt", "placeholder"];
      // The tables of the help show it on a narrow screen.
      if (element.localName === "td") names.push("data-label");
      found.push(...names.map((name) => element.getAttribute(name) ?? ""));
      for (const node of element.childNodes)
        if (node.nodeType === Node.TEXT_NODE) found.push(node.textContent ?? "");
    }
    return found;
  });
  return texts.flatMap((text) => {
    if (NOTES.has(text)) return [];
    const left = lettersOf(text.replaceAll(ADDRESSES, " ")).filter(
      (word) => ENGLISH.has(word) && !own.has(word),
    );
    return left.length > 0 ? [`${left.join(", ")}: ${text.trim()}`] : [];
  });
}
/** Mail and web addresses, and the names of the licences. */
const ADDRESSES = /\S+@\S+\.\S+|\w+:\/\/\S+|GPL-\S+/g;

/**
 * The texts that a player cannot read as a whole: past the edge of their box, or a word that breaks
 * without a hyphen. A dialog scrolls down, never sideways.
 */
const cutTexts = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    /** A long name of a street or of a place breaks or ends with "…", in every language. */
    const NAMES = "#street, #mission-result li, .fps-spike";
    const found = new Set<string>();
    const look = (node: Node) => {
      const text = node.textContent ?? "";
      const parent = node.parentElement;
      if (!text.trim() || !parent || parent.closest(`svg, ${NAMES}`)) return;
      if (!parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return;
      const boxes: Element[] = [];
      for (let one: Element | null = parent; one && one !== document.body; one = one.parentElement)
        if (!/^(inline|contents)$/.test(getComputedStyle(one).display)) boxes.push(one);
      // Texts for screen readers alone.
      if (boxes.some((box) => box.getBoundingClientRect().width <= 2)) return;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()].filter(({ width }) => width > 0);
      if (lines.length === 0 || lines.every(({ right }) => right < 0)) return;
      let [scrolls, inside] = [false, false];
      for (const box of boxes) {
        const { overflowX, overflowY, borderLeftWidth, backgroundColor } = getComputedStyle(box);
        const { left, right, top, bottom } = box.getBoundingClientRect();
        // The nearest box that a player sees, and each one that cuts.
        const seen = parseFloat(borderLeftWidth) > 0 || backgroundColor !== "rgba(0, 0, 0, 0)";
        if (overflowX !== "visible" || (seen && !inside)) {
          if (lines.some((line) => line.left < left - 1 || line.right > right + 1))
            found.add(`past the side: ${text.trim()}`);
          if (/auto|scroll/.test(overflowY)) scrolls = true;
          if (!scrolls && lines.some((line) => line.top < top - 2 || line.bottom > bottom + 2))
            found.add(`past the end: ${text.trim()}`);
        }
        inside ||= seen;
      }
      for (const word of text.matchAll(/[\p{Script=Latin}\p{N}]+/gu)) {
        // A soft hyphen or an address may break there.
        const before = text.charAt(word.index - 1);
        const after = text.charAt(word.index + word[0].length);
        if (before === "\u00ad" || after === "\u00ad" || parent.closest("a")) continue;
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const rows = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
        if (rows.size > 1) found.add(`broken: ${word[0]}`);
      }
    };
    for (const root of document.querySelectorAll(selector)) {
      const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (nodes.nextNode()) look(nodes.currentNode);
    }
    return [...found];
  }, selector);

/** The next touch brings the layout for fingers back after a key. */
const touchAgain = (page: Page) =>
  page.evaluate(() => {
    for (const type of ["pointerdown", "pointerup"])
      window.dispatchEvent(new PointerEvent(type, { pointerType: "touch" }));
  });

test.beforeEach(({ page }) => withoutPicture(page));

for (const [language, tongue] of Object.entries(TONGUES)) {
  const { start, menus, tag, name, loading }: Tongue = tongue;
  // The language of the browser is another one on purpose: only the choice counts.
  test.describe(`a player who chose ${name}`, () => {
    test.use({ locale: tag === "de" ? "hr-HR" : "de-DE" });

    test(`REQ-084 a journey in ${name}: the start, an errand, every dialog, the car and the result`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      await page.addInitScript(
        ([key, value]) => {
          window.localStorage.setItem(key, value);
        },
        [LANGUAGE_KEY, language] as const,
      );
      await page.addInitScript(() => {
        const status = () => document.querySelector("#status")?.textContent ?? "";
        const said = new Set<string>();
        const painted = new Set<string>();
        Object.assign(window, { loadingTexts: { said, painted } });
        new MutationObserver(() => said.add(status())).observe(document, {
          ...{ subtree: true, childList: true, characterData: true },
        });
        requestAnimationFrame(function look() {
          painted.add(status());
          if (!window.__ready) requestAnimationFrame(look);
        });
      });
      await load(page, "&teleport");
      const { said, painted } = await page.evaluate(() => {
        const { loadingTexts } = window as unknown as {
          loadingTexts: Readonly<Record<"said" | "painted", Set<string>>>;
        };
        return { said: [...loadingTexts.said], painted: [...loadingTexts.painted] };
      });
      const steps = [
        ...[loading, start.loading.world, start.loading.houses],
        ...[start.loading.streets, start.loading.picture],
      ];
      // The line is empty until the script of the page knows the language.
      expect(said.filter(Boolean)).toEqual(steps);
      expect(painted.filter((text) => text && !steps.includes(text))).toEqual([]);
      expect(await pageLanguage(page)).toBe(tag);
      await expect(page).toHaveTitle(start.page.title);

      const line = page.locator("#mission");
      const news = page.locator("#mission-news");
      await expect(line).toContainText(withKey(start.mission.accept.keys));
      await expect(page.locator("#key-hint")).toContainText(start.line.look);
      const left = () => (tag === "en" ? Promise.resolve([]) : englishLeft(page, tongue));
      await eachDialog(page, tongue, async (dialog) => {
        expect(await cutTexts(page, "dialog[open]"), dialog).toEqual([]);
        expect(await left(), dialog).toEqual([]);
      });
      await page.keyboard.press("KeyO");
      await page.getByRole("button", { name: menus.keys.open, exact: true }).click();
      await expect(dialogOf(page, menus.keys.title)).toBeVisible();
      expect(await cutTexts(page, "dialog.keys[open]"), menus.keys.title).toEqual([]);
      expect(await left(), menus.keys.title).toEqual([]);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);

      await page.keyboard.press("KeyE");
      await expect(line).toContainText(" → ");
      const errand = await page.evaluate(() => window.__game?.missions?.errand);
      if (!errand) throw new Error("no errand");
      const names = start.mission.names;
      await expect(line).toContainText(`${names[errand.id]} → `);
      expect(await left(), "with an errand").toEqual([]);

      await page.keyboard.press("KeyF");
      await expect.poll(() => mode(page)).toBe("car");
      await expect(page.locator("#key-hint")).toContainText(start.line.handbrake);
      await expect(page.locator("#speedometer")).toContainText(start.dial.trip({ km: 0 }));
      expect(await cutTexts(page, ".hud"), "in the car").toEqual([]);
      expect(await left(), "in the car").toEqual([]);

      for (const [index, { x, z }] of errand.checkpoints.entries()) {
        await page.evaluate(
          ([x, z]) => {
            const { __teleport } = window as unknown as {
              __teleport: (who: string, x: number, z: number, heading: number) => void;
            };
            __teleport("car", x, z, 0);
          },
          [x, z] as const,
        );
        await page.waitForFunction(
          (reached) => {
            const { phase, reached: now = 0 } = window.__game?.missions ?? {};
            return phase !== "running" || now > reached;
          },
          index,
          { timeout: 60_000 },
        );
      }
      await expect(page.locator("#mission-result h2")).toHaveText(start.mission.result.title);
      await expect(news).toContainText(start.mission.points({ points: 0 }));
      expect(await left(), "with the result").toEqual([]);
      await page.locator("#mission-result button", { hasText: start.close }).click();
      await expect(page.locator("#mission-result")).toBeHidden();

      await page.keyboard.press("KeyO");
      const options = dialogOf(page, menus.options.title);
      await expect(options.getByRole("radio", { name, exact: true })).toBeChecked();
    });
  });
}

const radio = (page: Page, { name }: Tongue) =>
  page.locator("dialog[open]").getByRole("radio", { name, exact: true });

/** The page, the open options and the display behind them are in the language. */
async function expectLanguage(page: Page, tongue: Tongue) {
  const { start, menus, tag } = tongue;
  await expect(dialogOf(page, menus.options.title)).toBeVisible();
  await expect(radio(page, tongue)).toBeChecked();
  await expect(radio(page, tongue)).toBeFocused();
  expect(await pageLanguage(page)).toBe(tag);
  await expect(page).toHaveTitle(start.page.title);
  await expect(page.locator("#sources-button")).toHaveText(start.page.sources);
}

test.describe("a German browser without a choice", () => {
  test.use({ locale: "de-DE" });

  test("REQ-084 the game starts in English, the language changes at once by mouse and keyboard, and stays after a reload", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await load(page);
    expect(await pageLanguage(page)).toBe("en");
    await page.keyboard.press("KeyO");
    await expect(radio(page, TONGUES.en)).toBeChecked();

    await page.getByText(TONGUES.de.name, { exact: true }).click();
    await expectLanguage(page, TONGUES.de);
    await expect(page.locator("#mission")).toContainText(withKey(de.start.mission.accept.keys));
    // The radio buttons are one stop of Tab; the arrows go from one to the next.
    await page.keyboard.press("ArrowLeft");
    await expectLanguage(page, TONGUES.zh);
    await page.keyboard.press("ArrowLeft");
    await expectLanguage(page, TONGUES.hr);
    await expect(page.locator("#mission")).toContainText(withKey(hr.start.mission.accept.keys));
    await expect(page.locator("#minimap")).toHaveAttribute("aria-label", hr.start.map.aroundTurned);
    await page.keyboard.press("Escape");
    // A dialog that was built before the change.
    await page.keyboard.press("KeyM");
    await expect(dialogOf(page, hr.start.map.title)).toBeVisible();
    await page.keyboard.press("Escape");

    await page.reload();
    await ready(page);
    expect(await pageLanguage(page)).toBe("hr");
    await expect(page.locator("#mission")).toContainText(withKey(hr.start.mission.accept.keys));
    // And back to the language that is part of the game.
    await page.keyboard.press("KeyO");
    await page.getByText(TONGUES.en.name, { exact: true }).click();
    await expectLanguage(page, TONGUES.en);
    expect(await englishLeft(page, TONGUES.en)).toEqual([]);
  });

  test("REQ-084 a language that does not load leaves the old one, says so, and loads the next time", async ({
    page,
    missing,
  }) => {
    test.setTimeout(240_000);
    missing.push('The texts of the language "hr" did not load');
    const texts = "**/assets/hr-*.js";
    await page.route(texts, (route) => route.abort());
    await load(page);
    await page.keyboard.press("KeyO");
    const choice = page.getByText(TONGUES.hr.name, { exact: true });
    await choice.click();
    const note = page.locator("#note-language");
    await expect(note).toHaveText(enMenus.options.languageFailed);
    await expect(radio(page, TONGUES.en)).toBeChecked();
    await expect(radio(page, TONGUES.hr)).toBeFocused();
    expect(await pageLanguage(page)).toBe("en");
    await page.unroute(texts);
    await choice.click();
    await expectLanguage(page, TONGUES.hr);
    await expect(note).toBeHidden();
  });
});

/** The longest of the texts, as a player sees them. */
const longest = (texts: object) =>
  (Object.values(texts) as string[]).toSorted((a, b) => b.length - a.length)[0] ?? "";
/** The longest name of a street, and the longest errand. */
const longNames = ({ tasks }: Texts["mission"]) => ({
  "#street": "Großfriedrichsburger Straße",
  "#mission p": tasks.bread({ place: "Discount-Bäckerei Ratschiller" }),
});
/** The notes with their longest texts, on foot and in the car. */
const notesOf = ({ police, ticket, jump, load, bus, door, call, mission }: Texts) => ({
  walk: {
    ...longNames(mission),
    "#police-banner": police.stop,
    "#ticket": "",
    "#jump-notice": "",
    "#door-hint": withKey(door.in.keys),
    "#call-hint": longest(call),
  },
  car: {
    ...longNames(mission),
    "#police-banner": police.stop,
    "#ticket": ticket.speed({ speed: 157, limit: 50 }),
    "#jump-notice": jump.next({ length: 12.3, seconds: 1.5, best: 23.4, bestSeconds: 2.1 }),
    "#load-notice": load.nowPaint,
    "#bus-notice": bus.stop,
    "#door-hint": "",
    "#call-hint": "",
  },
});

async function choose(page: Page, group: "language" | "textSize", value: string, touch: boolean) {
  await page.keyboard.press("KeyO");
  const input = page.locator(`dialog[open] input[name="${group}"][value="${value}"]`);
  await input.evaluate((one) => {
    (one as HTMLInputElement).click();
  });
  await expect(input).toBeChecked();
  if (group === "language")
    await expect.poll(() => pageLanguage(page)).toBe(TONGUES[value as keyof typeof TONGUES].tag);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  if (touch) await touchAgain(page);
}

/** In each language, window and text size: nothing is cut, overlaps or leaves the screen. */
async function expectFits(
  page: Page,
  sizes: readonly (readonly [number, number])[],
  { touch, state }: { touch: boolean; state: "walk" | "car" },
) {
  for (const [language, tongue] of Object.entries(TONGUES)) {
    await choose(page, "language", language, touch);
    for (const size of ["100", "200"]) {
      await choose(page, "textSize", size, touch);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        if (touch) await touchAgain(page);
        await fill(page, notesOf(tongue.start)[state]);
        const at = `${tongue.name}, ${width} x ${height} at ${size} %, ${state}`;
        await expect
          .poll(
            async () => {
              const shown = await shownParts(page, HUD_PARTS);
              const parts = shown.filter(({ box }) => box.width > 1 && box.height > 1);
              return {
                cut: await cutTexts(page, ".hud, .touch-controls"),
                pairs: overlappingPairs(parts),
                outside: outsideScreen(page, parts),
                middle: inTheMiddle(page, parts),
              };
            },
            { message: at, timeout: 20_000 },
          )
          .toEqual({ cut: [], pairs: [], outside: [], middle: [] });
        if (state === "car") continue;
        await eachDialog(page, tongue, async (dialog) => {
          if (touch) await touchAgain(page);
          await expect
            .poll(() => cutTexts(page, "dialog[open]"), { message: `${dialog}, ${at}` })
            .toEqual([]);
          const sideways = await page
            .locator("dialog[open]")
            .evaluate((element) => element.scrollWidth - element.clientWidth);
          expect(sideways, `${dialog}, ${at}`).toBe(0);
        });
        if (touch) await touchAgain(page);
      }
    }
    await choose(page, "textSize", "100", touch);
  }
}

test("REQ-084 every text fits on a desktop, in each language and at the largest size", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const sizes = [[1280, 720]] as const;
  await page.setViewportSize({ width: 1280, height: 720 });
  await withDetails(page, "large");
  await load(page);
  await expectFits(page, sizes, { touch: false, state: "walk" });
  await page.keyboard.press("KeyF");
  await expect.poll(() => mode(page)).toBe("car");
  await expectFits(page, sizes, { touch: false, state: "car" });
});

test.describe("a phone", () => {
  const upright = { width: 390, height: 844 };
  test.use({ viewport: upright, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

  test("REQ-084 a finger chooses the language, and the buttons change with it", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await load(page);
    const car = page.locator('[data-touch-button="enterCar"]');
    await expect(car).toHaveText(en.touch.enterCar.name);
    await page.locator(".touch-settings summary").tap();
    await page.getByRole("button", { name: en.touch.options, exact: true }).tap();
    await page.getByText(TONGUES.zh.name, { exact: true }).tap();
    await expectLanguage(page, TONGUES.zh);
    await page.getByRole("button", { name: zh.start.close, exact: true }).tap();
    await expect(page.locator("body")).toHaveClass(/touch-active/);
    await expect(car).toHaveText(zh.start.touch.enterCar.name);
    await expect(car).toHaveAttribute("aria-label", zh.start.touch.enterCar.label);
    await expect(page.locator("#mission")).toContainText(zh.start.mission.accept.touch);
    expect(await englishLeft(page, TONGUES.zh)).toEqual([]);
  });

  test("REQ-084 every text fits on a phone, upright and sideways, in each language", async ({
    page,
  }) => {
    test.setTimeout(900_000);
    const sizes = [
      [390, 844],
      [360, 640],
      [844, 390],
      [640, 320],
    ] as const;
    await withDetails(page, "small");
    await load(page);
    // Far from the car there is one button more.
    await page.addStyleTag({
      content: "[data-touch-button=callCar] { display: grid !important; }",
    });
    await expectFits(page, sizes, { touch: true, state: "walk" });
    await page.setViewportSize(upright);
    await touchAgain(page);
    await page.locator('[data-touch-button="enterCar"]').tap();
    await expect.poll(() => mode(page)).toBe("car");
    await expectFits(page, sizes, { touch: true, state: "car" });
  });
});
