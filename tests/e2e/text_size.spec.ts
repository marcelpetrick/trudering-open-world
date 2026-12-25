// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-072: the text size option scales the whole interface, and at no size does anything leave the
// screen or cover another part; the choice stays after a reload. The FPS box shows the frames.
import { expect, test, type Page } from "@playwright/test";
import { outsideScreen, overlappingPairs, shownParts, withoutPicture } from "./helpers/layout";

/** The largest size that each window has room for (A-72). */
const DESKTOPS = [
  // Low windows of a laptop: the errand box, the notes and the credit share little height.
  { width: 1366, height: 650, automatic: 100, largest: 175, dialogs: false },
  { width: 1280, height: 600, automatic: 100, largest: 150, dialogs: false },
  { width: 1024, height: 600, automatic: 100, largest: 150, dialogs: false },
  { width: 1000, height: 500, automatic: 100, largest: 125, dialogs: false },
  { width: 1024, height: 768, automatic: 100, largest: 175, dialogs: false },
  { width: 1280, height: 720, automatic: 100, largest: 200, dialogs: true },
  { width: 1920, height: 1080, automatic: 100, largest: 200, dialogs: false },
  { width: 2560, height: 1440, automatic: 125, largest: 200, dialogs: false },
  { width: 3840, height: 2160, automatic: 200, largest: 200, dialogs: true },
] as const;

/** Each device upright and sideways, and the sizes to check there. */
const TOUCH_DEVICES = [
  {
    name: "phone",
    sizes: [80, 100, 200],
    views: [
      { width: 390, height: 844, automatic: 100, largest: 125, dialogs: true },
      { width: 844, height: 390, automatic: 100, largest: 125, dialogs: true },
      { width: 640, height: 320, automatic: 100, largest: 100, dialogs: false },
      { width: 375, height: 553, automatic: 100, largest: 100, dialogs: false },
    ],
  },
  {
    name: "tablet",
    sizes: [80, 100, 150, 200],
    views: [
      { width: 834, height: 1194, automatic: 100, largest: 200, dialogs: true },
      { width: 1194, height: 834, automatic: 100, largest: 200, dialogs: true },
    ],
  },
] as const;

/** The parts of the HUD that must keep apart. On a touch screen the errand stands in the box. */
const HUD =
  "header, footer, #fps, #minimap, #speedometer, .touch-controls :is(button, summary), " +
  "#police-banner, #call-hint, body:not(.touch-active) #mission";

test.beforeEach(({ page }) => withoutPicture(page));

async function load(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./?volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
  return errors;
}

const rootSize = (page: Page) =>
  page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));

/** Chooses a text size in the options, as the player does. */
async function choose(page: Page, size: number | "auto") {
  await page.keyboard.press("KeyO");
  const options = page.getByRole("dialog", { name: "Options" });
  const name = size === "auto" ? "Automatic" : `${size} %`;
  await options.getByText(name, { exact: true }).click();
  await expect(options.getByRole("radio", { name, exact: true })).toBeChecked();
  const note = await options.locator("#note-textSize").textContent();
  await page.keyboard.press("KeyO");
  await expect(options).toBeHidden();
  return note;
}

/**
 * A key or a click switches a touch screen to the keyboard; the next touch switches it back. This
 * is that touch, without one that would press something.
 */
const touchAgain = (page: Page) =>
  page.evaluate(() =>
    window.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch" })),
  );

/** On the smallest phones held sideways the frame rate is a line in the HUD box (A-72). */
const IN_HUD_BOX = "header / fps";

/** The parts of the HUD, once they keep apart; they follow a new size within a few frames. */
async function expectApart(page: Page, at: string) {
  await expect
    .poll(
      async () => {
        const parts = await shownParts(page, HUD);
        const small = (page.viewportSize()?.width ?? 0) === 640;
        const pairs = overlappingPairs(parts).filter((pair) => !small || pair !== IN_HUD_BOX);
        return [pairs, outsideScreen(page, parts)];
      },
      { message: at, timeout: 20_000 },
    )
    .toEqual([[], []]);
}

/** Every dialog lies on the screen and needs no sideways scrolling. */
async function expectDialogs(page: Page, at: string) {
  const dialogs = [
    ["Help", () => page.keyboard.press("KeyH")],
    ["About", () => page.keyboard.press("KeyI")],
    ["Options", () => page.keyboard.press("KeyO")],
    ["What's new", () => page.keyboard.press("KeyL")],
    ["Vehicles", () => page.keyboard.press("KeyG")],
    ["Map", () => page.keyboard.press("KeyM")],
    // Sources has no key; on a touch screen it is in the help, so the click is sent to it.
    ["Sources and licences", () => page.locator("#sources-button").dispatchEvent("click")],
  ] as const;
  for (const [name, open] of dialogs) {
    await open();
    const dialog = page.getByRole("dialog", { name, exact: true });
    await expect(dialog).toBeVisible();
    const fit = await dialog.evaluate((element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return {
        inside: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight,
        sideways: element.scrollWidth - element.clientWidth,
      };
    });
    expect(fit, `${name} ${at}`).toEqual({ inside: true, sideways: 0 });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
}

/** Shows the notices of the game with their longest texts, as a chase and a call would. */
const showNotices = (page: Page) =>
  page.evaluate(() => {
    const banner = document.querySelector("#police-banner");
    const hint = document.querySelector("#call-hint");
    if (banner) banner.textContent = "Polizei: Bitte anhalten!";
    if (hint) hint.textContent = "The car cannot come while you are in a building.";
  });

interface View {
  readonly width: number;
  readonly height: number;
  readonly automatic: number;
  readonly largest: number;
  readonly dialogs: boolean;
}

/** Each size in one window: the root size, the note, the HUD and, at the ends, the dialogs. */
async function checkSizes(
  page: Page,
  view: View,
  sizes: readonly number[],
  { touch = false, font = 16 } = {},
) {
  const { width, height, automatic, largest } = view;
  await page.setViewportSize({ width, height });
  await choose(page, "auto");
  expect(await rootSize(page)).toBe((font * automatic) / 100);
  for (const size of sizes) {
    const shown = Math.min(size, largest);
    const note = await choose(page, size);
    expect(note).toContain(`${shown} %`);
    if (size > largest) expect(note).toContain("does not fit");
    expect(await rootSize(page)).toBe((font * shown) / 100);
    const at = `${width}x${height} at ${size}`;
    if (touch) {
      await touchAgain(page);
      await expect(page.locator(".touch-settings summary")).toBeVisible();
    }
    await showNotices(page);
    await expectApart(page, at);
    // Touch buttons are never too small to tap.
    for (const button of await shownParts(page, ".touch-controls :is(button, summary)")) {
      expect(Math.min(button.box.width, button.box.height), button.name).toBeGreaterThanOrEqual(44);
    }
    if (view.dialogs && (size === sizes[0] || size === sizes.at(-1))) {
      await expectDialogs(page, at);
    }
  }
}

test("REQ-072 every text size keeps the HUD and the dialogs of a desktop window apart", async ({
  page,
}) => {
  // Every window and size in one page; a machine without a graphics card takes its time.
  test.setTimeout(900_000);
  const errors = await load(page);
  await page.keyboard.press("KeyF");
  await expect(page.locator("#speedometer")).toBeVisible({ timeout: 60_000 });
  for (const desktop of DESKTOPS) await checkSizes(page, desktop, [80, 100, 150, 200]);
  expect(errors).toEqual([]);
});

test("REQ-072 a larger font of the browser counts for the limit and for the maps", async ({
  playwright,
  baseURL,
}, { project }) => {
  test.setTimeout(400_000);
  const { launchOptions } = project.use;
  const args = [...(launchOptions?.args ?? []), "--blink-settings=defaultFontSize=24"];
  const browser = await playwright.chromium.launch({ ...launchOptions, args });
  try {
    const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 720 } });
    await withoutPicture(page);
    const errors = await load(page);
    await page.keyboard.press("KeyF");
    await expect(page.locator("#speedometer")).toBeVisible({ timeout: 60_000 });
    expect(await rootSize(page)).toBe(24);
    // The map is drawn as large as it shows.
    const map = page.locator("#minimap");
    await expect(map).toHaveAttribute("width", "300");
    expect((await map.boundingBox())?.width).toBe(300);
    const view = { width: 1280, height: 720, automatic: 100, largest: 125, dialogs: true };
    await checkSizes(page, view, [100, 200], { font: 24 });
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
});

for (const device of TOUCH_DEVICES) {
  test.describe(`a ${device.name}`, () => {
    test.use({
      viewport: { width: device.views[0].width, height: device.views[0].height },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });

    test("REQ-072 every text size keeps the touch buttons, the HUD and the dialogs apart", async ({
      page,
    }) => {
      test.setTimeout(900_000);
      const errors = await load(page);
      await expect(page.locator(".touch-settings summary")).toBeVisible();
      for (const view of device.views) await checkSizes(page, view, device.sizes, { touch: true });
      // In the car the pedals take more room. A tap, so the touch buttons stay.
      await page.setViewportSize(device.views[0]);
      await touchAgain(page);
      await page.locator('[data-touch-button="enterCar"]').tap();
      // Not the dial: it hides where it has no room, and the HUD line shows the speed.
      await expect
        .poll(() => page.evaluate(() => window.__game?.mode), { timeout: 60_000 })
        .toBe("car");
      // The car is called only on foot.
      await page.locator("#call-hint").evaluate((hint) => (hint.textContent = ""));
      for (const view of device.views) {
        await page.setViewportSize(view);
        await expectApart(page, `${device.name} ${view.width}x${view.height} in the car`);
      }
      expect(errors).toEqual([]);
    });
  });
}

test("REQ-072 the text size and the FPS box stay after a reload, small, large or off", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  const box = page.locator("#fps");
  await expect(box).toHaveAttribute("data-size", "large");
  const width = async () => (await box.boundingBox())?.width ?? 0;
  expect(await width()).toBeCloseTo(13 * 16, 0);
  await choose(page, 150);
  expect(await width()).toBeCloseTo(13 * 24, 0);
  await page.keyboard.press("KeyO");
  const options = page.getByRole("dialog", { name: "Options" });
  const small = options.getByText("Small", { exact: true });
  // The button that shows is as large as its target.
  expect((await small.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await small.click();
  await expect(box).toHaveAttribute("data-size", "small");
  await page.reload();
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
  expect(await rootSize(page)).toBe(24);
  await expect(box).toHaveAttribute("data-size", "small");
  expect(await width()).toBeCloseTo(8 * 24, 0);
  await page.keyboard.press("KeyO");
  await options.getByText("Off", { exact: true }).click();
  await expect(box).toBeHidden();
  await options.getByText("Large", { exact: true }).click();
  await expect(box).toBeVisible();
  expect(errors).toEqual([]);
});
