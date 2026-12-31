// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-015: touch controls on phones and tablets (Playwright touch emulation per device).
// Touches go through the Chromium DevTools protocol, so the page sees real touch pointers.
import { expect, test, type CDPSession, type Locator, type Page } from "./helpers/test";
import { VEHICLES } from "../../src/car/spec";
import { modeWords } from "../../src/game/mode";
import { ABOUT } from "../../src/ui/about";
import {
  coveredControls,
  inTheMiddle,
  outsideScreen,
  overlaps,
  shownParts,
  withoutPicture,
  type Box,
} from "./helpers/layout";
import { doorWay, house, phase, place, toDoor } from "./helpers/house";
import { atTheStart, go, race, throughTheGates } from "./helpers/race";
import { drawnNow, ticks, ticksPassed } from "./helpers/simTime";

async function load(page: Page, search = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`./${search}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return errors;
}

async function game(page: Page) {
  const state = await page.evaluate(() => {
    const view = window.__game;
    return (
      view && {
        mode: view.mode,
        player: { ...view.player },
        car: { ...view.car },
        orbit: { ...view.orbit },
        touch: { ...view.touch, stick: { ...view.touch.stick }, held: [...view.touch.held] },
      }
    );
  });
  if (!state) throw new Error("window.__game is not set");
  return state;
}

/** Multi-touch fingers by id; each call sends the full set of fingers down. */
function fingers(cdp: CDPSession) {
  const down = new Map<number, { x: number; y: number }>();
  const send = (type: "touchStart" | "touchMove") =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: [...down].map(([id, { x, y }]) => ({ id, x, y })),
    });
  return {
    async start(id: number, x: number, y: number) {
      down.set(id, { x, y });
      await send("touchStart");
    },
    async move(id: number, x: number, y: number) {
      down.set(id, { x, y });
      await send("touchMove");
    },
    /** Lifts one finger; the others stay down. */
    async lift(id: number) {
      const { x, y } = down.get(id) ?? { x: 0, y: 0 };
      down.delete(id);
      // Here the browser wants the fingers that go up, not those that stay.
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [{ id, x, y }],
      });
    },
    /** Lifts every finger. */
    async end() {
      down.clear();
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    },
  };
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element is not visible");
  return box;
}

async function centre(locator: Locator) {
  const box = await boxOf(locator);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The least size of a touch button; most have 48 px and more, those of the full grid 44 px. */
const LEAST = 44;

/** Every visible control is large enough, inside the viewport and clear of the HUD. */
async function expectCleanLayout(page: Page) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");
  // A button is a little smaller while a finger is on it, and 80 ms after that.
  await page.waitForFunction(
    () => document.querySelector(".touch-controls")?.getAnimations({ subtree: true }).length === 0,
  );
  const hud = [await boxOf(page.locator("header")), await boxOf(page.locator("footer"))];
  const controls = page.locator(
    ".touch-controls :is(button, summary):visible, .touch-stick:visible",
  );
  const count = await controls.count();
  expect(count).toBeGreaterThan(2);
  for (let index = 0; index < count; index++) {
    // On a slow machine it can still be pressed here: then it grows back in a moment.
    await expect
      .poll(async () => {
        const { width, height } = await boxOf(controls.nth(index));
        return Math.min(width, height);
      })
      .toBeGreaterThanOrEqual(LEAST);
    const box = await boxOf(controls.nth(index));
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    for (const text of hud) expect(overlaps(box, text)).toBe(false);
  }
}

/** Saves a screenshot for the README when TOUCH_SCREENSHOTS names a folder. */
async function shoot(page: Page, name: string) {
  const folder = process.env.TOUCH_SCREENSHOTS;
  if (!folder) return;
  // Let the game draw frames at the current size first; software WebGL is slow at it.
  const ticks = await page.evaluate(() => window.__game?.ticks ?? 0);
  await page.waitForFunction((after) => (window.__game?.ticks ?? 0) > after + 180, ticks);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${folder}/${name}` });
}

/** For the tests that read only the page. TOUCH_SCREENSHOTS asks for pictures with the game behind. */
const pageOnly = async (page: Page) => {
  if (!process.env.TOUCH_SCREENSHOTS) await withoutPicture(page);
};

test("walk with the stick, look, pinch, drive with the pedals and fly by touch", async ({
  page,
}) => {
  const errors = await load(page);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const cdp = await page.context().newCDPSession(page);
  const touch = fingers(cdp);

  // The controls show on a touch device, and the key help is gone from the HUD.
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  await expect(page.locator(".touch-controls")).toBeVisible();
  await expect(page.locator(".key-help")).toBeHidden();
  await expect(page.getByRole("button", { name: "Get in the car" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start the toy airplane" })).toBeVisible();
  for (const element of ["body", "body > canvas"]) {
    expect(await page.locator(element).evaluate((node) => getComputedStyle(node).touchAction)).toBe(
      "none",
    );
  }

  // Walk: the thumb lands on the name of the street; the stick appears below the HUD and pushes
  // forward.
  const start = await game(page);
  const thumb = (await boxOf(page.locator("#street"))).x + 20;
  await touch.start(1, thumb, 30);
  await expect(page.locator(".touch-stick")).toBeVisible();
  await expectCleanLayout(page);
  await touch.move(1, thumb, 30 - 14);
  // A quarter deflection walks slowly: analog, below the run threshold.
  const slow = (await game(page)).touch;
  expect(Math.hypot(slow.stick.x, slow.stick.y)).toBeGreaterThan(0);
  expect(Math.hypot(slow.stick.x, slow.stick.y)).toBeLessThan(0.5);
  expect(slow.held).toEqual([]);
  await touch.move(1, thumb, 30 - 80);
  const full = (await game(page)).touch;
  expect(full.stick.y).toBeCloseTo(-1, 6);
  expect(full.held).toEqual(["run"]);
  await page.waitForTimeout(1500);
  await touch.end();
  const walked = await game(page);
  expect(walked.touch.stick).toEqual({ x: 0, y: 0 });
  expect(walked.touch.held).toEqual([]);
  // The player spawns 2 m behind the car and runs into its rear bumper.
  expect(
    Math.hypot(walked.player.x - start.player.x, walked.player.z - start.player.z),
  ).toBeGreaterThan(1);

  // Look: a 100 px drag to the right on the right half turns the view by 0.5 rad. The
  // fingers land on free ground between the top buttons and the bottom buttons.
  const topRow = await boxOf(page.locator(".touch-top"));
  const arc = await boxOf(page.locator(".touch-arc:visible"));
  const middle = (topRow.y + topRow.height + arc.y) / 2;
  const before = (await game(page)).orbit;
  await touch.start(1, width * 0.6, middle);
  await touch.move(1, width * 0.6 + 50, middle);
  await touch.move(1, width * 0.6 + 100, middle);
  await touch.end();
  const turned = (await game(page)).orbit;
  expect(turned.yaw).toBeCloseTo(before.yaw - 0.5, 6);

  // Pinch: spreading two fingers from 60 px to 120 px halves the camera distance. All fingers start
  // within 30 px of the middle: a low window with the frame rate box has its buttons beyond that.
  await touch.start(1, width * 0.7, middle - 30);
  await touch.start(2, width * 0.7, middle + 30);
  await touch.move(1, width * 0.7, middle - 60);
  await touch.move(2, width * 0.7, middle + 60);
  await touch.end();
  const zoomed = (await game(page)).orbit;
  expect(zoomed.distance).toBeCloseTo(turned.distance / 2, 6);
  expect(zoomed.yaw).toBe(turned.yaw);

  // Another finger takes the place of the first one: the view stays until the two move again.
  await touch.start(1, width * 0.7, middle);
  await touch.start(2, width * 0.7, middle + 30);
  await touch.lift(1);
  await touch.start(3, width * 0.7, middle - 30);
  // From 60 px to 30 px; the browser leaves out a move of a few pixels.
  await touch.move(3, width * 0.7, middle);
  await touch.end();
  expect((await game(page)).orbit.distance / zoomed.distance).toBeCloseTo(60 / 30, 6);

  // Car: the car button gets in within 4 m; gas and the stick to the right drive a curve.
  await page.getByRole("button", { name: "Get in the car" }).tap();
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await expect(page.getByRole("button", { name: "Gas pedal" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Handbrake" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hold to repair the car" })).toBeVisible();
  await expectCleanLayout(page);
  const parked = (await game(page)).car;
  const gas = await centre(page.getByRole("button", { name: "Gas pedal" }));
  await touch.start(1, gas.x, gas.y);
  await touch.start(2, width * 0.15, height * 0.8);
  await touch.move(2, width * 0.15 + 30, height * 0.8);
  const driving = (await game(page)).touch;
  expect(driving.held).toEqual(["accelerate"]);
  expect(driving.stick.x).toBeGreaterThan(0.3);
  expect(driving.stick.y).toBe(0);
  await expect
    .poll(async () => (await game(page)).car.speed, { timeout: 20_000 })
    .toBeGreaterThan(2);
  await touch.end();
  const drove = (await game(page)).car;
  expect(Math.hypot(drove.x - parked.x, drove.z - parked.z)).toBeGreaterThan(0.5);
  // Steering right turns the car towards -x: the heading goes down.
  expect(Math.sin(drove.heading - parked.heading)).toBeLessThan(0);
  expect((await game(page)).touch.held).toEqual([]);
  await shoot(page, `touch-car-${test.info().project.name}.png`);
  await page.getByRole("button", { name: "Get out of the car" }).tap();
  await expect.poll(async () => (await game(page)).mode).toBe("walk");

  // Fly: up and down show only in fly; holding up is a held button.
  await page.getByRole("button", { name: "Start the toy airplane" }).tap();
  await expect.poll(async () => (await game(page)).mode).toBe("fly");
  const up = await centre(page.getByRole("button", { name: "Fly up" }));
  await expect(page.getByRole("button", { name: "Fly down" })).toBeVisible();
  await touch.start(1, up.x, up.y);
  expect((await game(page)).touch.held).toEqual(["ascend"]);
  const airplane = () =>
    page.evaluate(() => {
      const plane = window.__game?.plane;
      if (!plane) throw new Error("no airplane in the air");
      return { ...plane };
    });
  // REQ-057: up lifts the airplane well above the 12 m of the take-off, clear of the houses.
  const launched = await airplane();
  await ticksPassed(page, await ticks(page), 180);
  const high = await airplane();
  expect(high.y - launched.y).toBeGreaterThan(15);
  // The stick to the front right flies ahead in a right turn: the right wing drops, and the
  // heading goes down.
  await touch.start(2, width * 0.15, height * 0.8);
  await touch.move(2, width * 0.15 + 40, height * 0.8 - 40);
  const stick = (await game(page)).touch.stick;
  expect(stick.x).toBeGreaterThan(0.3);
  expect(stick.y).toBeLessThan(-0.3);
  await ticksPassed(page, await ticks(page), 60);
  const turning = await airplane();
  expect(turning.bank).toBeGreaterThan(0.1);
  expect(turning.heading).toBeLessThan(high.heading - 0.2);
  expect(Math.hypot(turning.x - high.x, turning.z - high.z)).toBeGreaterThan(3);
  await touch.end();
  expect((await game(page)).touch.held).toEqual([]);
  await page.getByRole("button", { name: "Land the toy airplane" }).tap();
  await expect.poll(async () => (await game(page)).mode).toBe("walk");

  // The page never scrolls.
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
  expect(errors).toEqual([]);
});

test("turning the device re-lays out the controls and resizes the canvas", async ({ page }) => {
  const errors = await load(page);
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const first = page.viewportSize();
  if (!first) throw new Error("no viewport");
  const iphone = (await page.evaluate(() => navigator.userAgent)).includes("iPhone");
  const portrait = first.height > first.width;
  // The landscape hint shows on an iPhone held upright only.
  await expect(page.locator(".touch-rotate")).toBeVisible({ visible: iphone && portrait });
  await expectCleanLayout(page);
  await shoot(page, `touch-${portrait ? "portrait" : "landscape"}.png`);

  const turned = { width: first.height, height: first.width };
  await page.setViewportSize(turned);
  // Within one frame: the canvas fills the new viewport and the controls follow.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  const canvas = await boxOf(page.locator("body > canvas"));
  expect([canvas.width, canvas.height]).toEqual([turned.width, turned.height]);
  await expect(page.locator(".touch-rotate")).toBeVisible({ visible: iphone && !portrait });
  await expectCleanLayout(page);
  const arc = await boxOf(page.locator(".touch-arc:visible"));
  expect(arc.x + arc.width).toBeLessThanOrEqual(turned.width);
  expect(arc.y + arc.height).toBeLessThanOrEqual(turned.height);
  await shoot(page, `touch-${portrait ? "landscape" : "portrait"}.png`);
  expect(errors).toEqual([]);
});

/** Small phones, sideways and upright, next to the device of the project. */
const SMALL_PHONES = [
  { width: 750, height: 340 },
  { width: 667, height: 375 },
  { width: 640, height: 360 },
  { width: 360, height: 640 },
  // With the bars of the browser: three rows of pedals have no room below the round buttons.
  { width: 375, height: 553 },
  { width: 360, height: 553 },
  { width: 320, height: 568 },
] as const;

test("REQ-015 no touch button covers another button or the HUD in any mode, map open or closed", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await pageOnly(page);
  const errors = await load(page, "?volume=0");
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const device = page.viewportSize();
  if (!device) throw new Error("no viewport");
  const map = page.getByRole("button", { name: "Map", exact: true });
  const press = (name: string) => page.getByRole("button", { name, exact: true }).tap();
  // The buttons to tap to reach each mode from the one before, and a button only it shows.
  const modes = [
    { mode: "walk", taps: [], shows: "Get in the car" },
    { mode: "car", taps: ["Get in the car"], shows: "Hold to repair the car" },
    {
      mode: "pogo",
      taps: ["Get out of the car", "Pogo stick"],
      shows: "Hold to charge a big jump",
    },
    // The last one: the parachute glides ahead, away from the car (REQ-071).
    { mode: "fly", taps: ["Get off the pogo stick", "Start the toy airplane"], shows: "Fly up" },
  ] as const;
  for (const { mode, taps, shows } of modes) {
    for (const name of taps) await press(name);
    await expect(page.getByRole("button", { name: shows, exact: true })).toBeVisible();
    // The offer of an errand (REQ-050) ends in the fly view, which takes its button away.
    await expect(page.locator('[data-touch-button="errand"]')).toBeVisible({
      visible: mode !== "fly",
      timeout: 30_000,
    });
    for (const open of [false, true]) {
      if (open) await map.tap();
      await expect(map).toHaveAttribute("aria-pressed", String(open));
      for (const size of [device, ...SMALL_PHONES]) {
        await page.setViewportSize(size);
        const label = `${mode}, ${size.width} x ${size.height}, map ${open ? "open" : "closed"}`;
        // The buttons follow a new size, or a HUD box that the map makes taller, one frame later.
        for (let frame = 0; frame < 2; frame++) await drawnNow(page);
        // The speedometer (REQ-064) follows with the next drawn frames, seconds on a slow machine.
        await expect
          .poll(async () => (await coveredControls(page)).pairs, {
            message: label,
            timeout: 30_000,
          })
          .toEqual([]);
        await test.step(label, () => expectCleanLayout(page));
      }
      await page.setViewportSize(device);
    }
    await map.tap();
  }
  expect(errors).toEqual([]);
});

/** The longest words of the buttons that a player can see at once: the German ones. */
const GERMAN: Readonly<Record<string, string>> = {
  ...{ callCar: "Auto rufen", picnic: "Picknick", feed: "Füttern", enterCar: "Auto" },
  ...{
    repair: "Repa\u00adrieren",
    honk: "Klingel",
    handbrake: "Hand\u00adbremse",
    exitCar: "Raus",
  },
  ...{ fire: "Schuss", boost: "Turbo", brake: "Bremse", accelerate: "Gas", errand: "Auftrag" },
  ...{ load: "Wasser", descend: "▼", ascend: "▲", drop: "Abwurf", jump: "Sprung" },
  ...{ pogo: "Gehen", fly: "Fliegen" },
};
/** Each shares its place with a longer word. */
const SHARED = [
  '[data-touch-mode="walk"] [data-touch-button="door"]',
  '[data-touch-mode="walk"] [data-touch-button="pogo"]',
  '[data-touch-mode="car"] [data-touch-button="paint"]',
];

test("REQ-015 every button of a mode fits at once with German words, sideways and upright", async ({
  page,
}) => {
  test.skip(test.info().project.name !== "iphone-14", "The test sets the sizes itself.");
  test.setTimeout(240_000);
  await pageOnly(page);
  const errors = await load(page, "?volume=0");
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const device = page.viewportSize();
  if (!device) throw new Error("no viewport");
  /** Also the buttons that wait for their place, such as the paint shop, or for their feature. */
  const everyButton = (group: string) =>
    [
      `${group} button { display: grid !important; }`,
      `${SHARED.join(", ")} { display: none !important; }`,
    ].join("\n");
  /** Writes the German words; the result is the buttons that cut theirs. */
  const cutWords = (group: string) =>
    page.locator(`${group} button, [data-touch-button="errand"]`).evaluateAll((buttons, words) => {
      const cut = buttons.filter((button) => {
        const word = words[button.getAttribute("data-touch-button") ?? ""];
        if (word) button.textContent = word;
        return button.scrollWidth > button.clientWidth || button.scrollHeight > button.clientHeight;
      });
      window.dispatchEvent(new Event("resize"));
      return cut.map(
        (button) => `${button.textContent} ${button.scrollWidth}/${button.clientWidth}`,
      );
    }, GERMAN);
  const modes = [
    { mode: "walk", taps: [], count: 5 },
    { mode: "pogo", taps: ["Pogo stick"], count: 4 },
    { mode: "car", taps: ["Get off the pogo stick", "Get in the car"], count: 8 },
    { mode: "fly", taps: ["Get out of the car", "Start the toy airplane"], count: 6 },
  ] as const;
  for (const { mode, taps, count } of modes) {
    for (const name of taps) await page.getByRole("button", { name, exact: true }).tap();
    const group = `[data-touch-mode="${mode}"]`;
    await expect(page.locator(group)).toBeVisible();
    const style = await page.addStyleTag({ content: everyButton(group) });
    for (const [width, height] of [
      [640, 360],
      [360, 640],
    ] as const) {
      const message = `${mode}, ${width} x ${height}`;
      await page.setViewportSize({ width, height });
      for (let frame = 0; frame < 2; frame++) await drawnNow(page);
      await expect.poll(() => cutWords(group), { message }).toEqual([]);
      await expect
        .poll(async () => (await coveredControls(page)).pairs, { message, timeout: 30_000 })
        .toEqual([]);
      const own = await shownParts(page, `${group} button`);
      expect(own.length, message).toBe(count);
      expect([outsideScreen(page, own), inTheMiddle(page, own)], message).toEqual([[], []]);
      // The stick of 112 px stands at the left edge, 12 px from it.
      if (mode === "car" || mode === "fly")
        expect(Math.min(...own.map(({ box }) => box.x)), message).toBeGreaterThanOrEqual(12 + 112);
      await test.step(message, () => expectCleanLayout(page));
      await shoot(page, `touch-all-${mode}-${width}.png`);
    }
    await page.setViewportSize(device);
    await style.evaluate((node) => (node as Element).remove());
  }
  expect(errors).toEqual([]);
});

/** Long names of the shipped map, two of them in one word. */
const LONG_STREETS = ["Großfriedrichsburger Straße", "Schwarzenkopfstraße", "Schwarzspechtstraße"];

test("REQ-015 in the car with the map open the HUD box and its texts stay in their place on phones 320 to 430 px wide", async ({
  page,
}) => {
  test.skip(test.info().project.name !== "iphone-14", "The test sets the sizes itself.");
  test.setTimeout(240_000);
  await pageOnly(page);
  const errors = await load(page, "?volume=0");
  await page.getByRole("button", { name: "Get in the car" }).tap();
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await page.getByRole("button", { name: "Map", exact: true }).tap();
  await expect(page.locator("#minimap")).toBeVisible();
  // The bar shows for a damaged car alone (REQ-079).
  await page.locator("#car-health").evaluate((bar) => {
    bar.classList.remove("whole");
    bar.style.setProperty("display", "flex", "important");
  });
  const lines = VEHICLES.map(({ id }) => {
    const { name, speed } = modeWords("car", 200 / 3.6, false, id);
    return `${name} · ${speed}`;
  });
  expect(lines).toEqual(
    ["Car", "Buggy", "Tank", "Bus", "Bicycle"].map((name) => `${name} · 200 km/h`),
  );
  // Wider letters stand for the wide fonts of other systems.
  for (const spacing of ["normal", "0.06em"]) {
    await page.evaluate((spacing) => (document.body.style.letterSpacing = spacing), spacing);
    for (const width of [320, 340, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 700 });
      const label = `${width} px, letter spacing ${spacing}`;
      const parts = await shownParts(page, "header, #minimap, #car-health");
      expect(parts.map(({ name }) => name).sort(), label).toEqual([
        "car-health",
        "header",
        "minimap",
      ]);
      expect(outsideScreen(page, parts), label).toEqual([]);
      // Text can run out of its element, so each piece of text is measured. The game writes its
      // own texts with the next frame; here it gets none in between.
      const past = await page.evaluate(
        ([lines, streets]) => {
          const header = document.querySelector("header");
          const map = document.querySelector("#minimap");
          const [mode, street] = [
            document.querySelector("#mode"),
            document.querySelector("#street"),
          ];
          if (!header || !map || !mode || !street) throw new Error("no HUD");
          const found: string[] = [];
          for (const line of lines) {
            for (const name of streets) {
              [mode.textContent, street.textContent] = [line, name];
              const box = header.getBoundingClientRect();
              if (box.left < 0 || box.right > window.innerWidth)
                found.push(`box: ${line}, ${name}`);
              for (const part of header.querySelectorAll("#street, #car-health, #mission")) {
                const text = document.createRange();
                text.selectNodeContents(part);
                // On the narrowest phones the errand stands below the map, as wide as the box.
                const { left, bottom } = map.getBoundingClientRect();
                const beside = [...text.getClientRects()].filter(({ top }) => top < bottom);
                if (Math.max(...beside.map(({ right }) => right)) > left - 8)
                  found.push(`${part.id || part.className}: ${line}, ${name}`);
              }
            }
          }
          return found;
        },
        [lines, LONG_STREETS] as const,
      );
      expect(past, label).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

test("REQ-048 REQ-053 the ? button opens the help, which fits the screen and closes again", async ({
  page,
}) => {
  await pageOnly(page);
  const errors = await load(page);
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const button = page.getByRole("button", { name: "Help", exact: true });
  await expect(button).toBeVisible();
  const box = await boxOf(button);
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
  await expectCleanLayout(page);

  await button.tap();
  const dialog = page.getByRole("dialog", { name: "Help" });
  await expect(dialog).toBeVisible();
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");
  const fit = await boxOf(dialog);
  expect(fit.x).toBeGreaterThanOrEqual(0);
  expect(fit.y).toBeGreaterThanOrEqual(0);
  expect(fit.x + fit.width).toBeLessThanOrEqual(viewport.width);
  expect(fit.y + fit.height).toBeLessThanOrEqual(viewport.height);
  // The last setting row is at the end of the dialog; it scrolls into view inside it.
  const last = dialog.getByRole("cell", { name: "?quality=high", exact: true });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await dialog.evaluate((node) => node.scrollTo(0, 0));
  await expect(dialog.getByRole("heading", { name: "Help", level: 2 })).toBeInViewport();
  await shoot(
    page,
    `help-${viewport.height > viewport.width ? "portrait" : "landscape"}-${test.info().project.name}.png`,
  );

  await dialog.getByRole("button", { name: "Close" }).tap();
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();

  // REQ-053: the About button in the help opens About, which fits the screen too.
  await button.tap();
  await dialog.getByRole("button", { name: "About", exact: true }).tap();
  await expect(dialog).toBeHidden();
  const about = page.getByRole("dialog", { name: "About" });
  await expect(about).toBeVisible();
  const aboutBox = await boxOf(about);
  expect(aboutBox.x).toBeGreaterThanOrEqual(0);
  expect(aboutBox.y).toBeGreaterThanOrEqual(0);
  expect(aboutBox.x + aboutBox.width).toBeLessThanOrEqual(viewport.width);
  expect(aboutBox.y + aboutBox.height).toBeLessThanOrEqual(viewport.height);
  const mail = about.getByRole("link", { name: ABOUT.mail });
  await mail.scrollIntoViewIfNeeded();
  await expect(mail).toBeInViewport();
  await about.getByRole("button", { name: "Close" }).tap();
  await expect(about).toBeHidden();
  await expect(button).toBeFocused();
  await button.tap();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test("REQ-015 REQ-019 the Sound box in the touch settings mutes like U", async ({ page }) => {
  await pageOnly(page);
  // ?volume=0 keeps the started sound silent; an automated browser starts muted.
  const errors = await load(page, "?volume=0");
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const label = page.locator("#sound");
  const sound = page.getByRole("checkbox", { name: "Sound" });
  const audio = () => page.evaluate(() => window.__game?.audio);
  await expect(label).toHaveText("Muted (U)");
  await page.locator(".touch-settings summary").tap();
  await expect(sound).toBeVisible();
  await expect(sound).not.toBeChecked();
  await expectCleanLayout(page);
  // The open panel fits the screen in portrait and landscape.
  const viewport = page.viewportSize() ?? { width: 0, height: 0 };
  const settings = await boxOf(page.locator(".touch-settings-panel"));
  expect(settings.x).toBeGreaterThanOrEqual(0);
  expect(settings.x + settings.width).toBeLessThanOrEqual(viewport.width);
  expect(settings.y + settings.height).toBeLessThanOrEqual(viewport.height);
  await shoot(page, `touch-settings-${test.info().project.name}.png`);

  // The tap turns the sound on and counts as the gesture that starts the audio.
  await sound.tap();
  await expect(label).toHaveText("Sound on (U)");
  await expect(sound).toBeChecked();
  expect(await audio()).toMatchObject({ muted: false, started: true });

  // U on the focused box mutes, and the box follows.
  await page.keyboard.press("KeyU");
  await expect(label).toHaveText("Muted (U)");
  await expect(sound).not.toBeChecked();
  expect((await audio())?.muted).toBe(true);
  await sound.tap();
  await expect(label).toHaveText("Sound on (U)");
  expect((await audio())?.muted).toBe(false);
  // The choice is stored like the one made with U.
  expect(await page.evaluate(() => localStorage.getItem("trudering-open-world.muted"))).toBe("0");
  expect(errors).toEqual([]);
});

test("REQ-035 the Picnic touch button toggles the blanket and is hidden when driving", async ({
  page,
}) => {
  await load(page, "?volume=0");
  const picnic = page.getByRole("button", { name: "Picnic", exact: true });
  await expect(picnic).toBeVisible();
  await expectCleanLayout(page);
  await picnic.tap();
  // Setting up and packing are animations in game ticks; a software-rendered CI frame is slow.
  const settled = { timeout: 20_000 };
  await expect
    .poll(() => page.evaluate(() => window.__game?.picnic.state), settled)
    .toBe("sitting");
  await picnic.tap();
  await expect.poll(() => page.evaluate(() => window.__game?.picnic.state), settled).toBe("idle");
  await page.getByRole("button", { name: "Get in the car" }).tap();
  await expect(picnic).toBeHidden();
});

test("REQ-047 the Pogo button gets on the stick, Jump charges a big jump and Walk gets off", async ({
  page,
}) => {
  await load(page, "?volume=0");
  const pogo = page.getByRole("button", { name: "Pogo stick" });
  await expect(pogo).toBeVisible();
  await expectCleanLayout(page);
  await pogo.tap();
  const onStick = () => page.evaluate(() => window.__game?.pogo !== undefined);
  await expect.poll(onStick).toBe(true);
  const jump = page.getByRole("button", { name: "Hold to charge a big jump" });
  await expect(jump).toBeVisible();
  await expect(page.getByRole("button", { name: "Get in the car" })).toBeHidden();
  await expectCleanLayout(page);

  // Holding Jump charges the next takeoff to the full 2.5 m jump.
  const touch = fingers(await page.context().newCDPSession(page));
  const at = await centre(jump);
  await touch.start(1, at.x, at.y);
  await expect.poll(async () => (await game(page)).touch.held).toEqual(["jump"]);
  await expect
    .poll(() => page.evaluate(() => window.__game?.pogo?.lastJump), { timeout: 30_000 })
    .toBe(2.5);
  await touch.end();
  await expect.poll(async () => (await game(page)).touch.held).toEqual([]);

  await page.getByRole("button", { name: "Get off the pogo stick" }).tap();
  await expect.poll(onStick).toBe(false);
  await expect(pogo).toBeVisible();
});

test("REQ-015 the game keys work while a tapped touch button has the focus", async ({ page }) => {
  const errors = await load(page, "?volume=0");
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };

  // V starts the airplane and hides the controls: the last input is the keyboard.
  const picnic = page.getByRole("button", { name: "Picnic", exact: true });
  await picnic.tap();
  await expect(picnic).toBeFocused();
  await page.keyboard.press("KeyV");
  await expect.poll(async () => (await game(page)).mode).toBe("fly");
  expect((await game(page)).touch.shown).toBe(false);
  await page.keyboard.press("KeyV");
  await expect.poll(async () => (await game(page)).mode).toBe("walk");
  await page.touchscreen.tap(width * 0.3, height * 0.5);
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);

  // A slider keeps the arrow keys, and the controls stay.
  await page.locator(".touch-settings summary").tap();
  const slider = page.getByRole("slider", { name: "Look sensitivity" });
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("1.1");
  expect((await game(page)).touch.shown).toBe(true);

  // The vehicle menu gives the focus back to its button; W walks from there.
  const vehicles = page.getByRole("button", { name: "Vehicles", exact: true });
  await vehicles.tap();
  const menu = page.getByRole("dialog", { name: "Vehicles" });
  // A decal goes on by touch too (REQ-083).
  await menu.getByText("Stripes").tap();
  await expect.poll(async () => (await game(page)).car.decal).toBe("stripes");
  await menu.getByRole("button", { name: "Close" }).tap();
  await expect(menu).toBeHidden();
  await expect(vehicles).toBeFocused();
  const start = (await game(page)).player;
  await page.keyboard.down("KeyW");
  // The car has just got its stripes; a software-rendered CI frame can stand still for seconds.
  await expect
    .poll(
      async () => {
        const { x, z } = (await game(page)).player;
        return Math.hypot(x - start.x, z - start.z);
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0.3);
  await page.keyboard.up("KeyW");
  expect((await game(page)).touch.shown).toBe(false);
  expect(errors).toEqual([]);
});

test("REQ-015 REQ-048 a thumb held on the stick does not steer behind an open dialog", async ({
  page,
}) => {
  const errors = await load(page, "?volume=0");
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const touch = fingers(await page.context().newCDPSession(page));
  const [x, y] = [width * 0.15, height * 0.8];
  const dialogs = [
    // I and a click from the script leave the thumb on the stick and the touch controls shown.
    { name: "About", open: () => page.keyboard.press("KeyI") },
    {
      name: "Sources and licences",
      open: () => page.locator("#sources-button").evaluate((node: HTMLElement) => node.click()),
    },
  ];
  for (const { name, open } of dialogs) {
    await touch.start(1, x, y);
    await touch.move(1, x, y - 60);
    const held = (await game(page)).touch;
    expect(held.stick.y, name).toBeCloseTo(-1, 6);
    expect(held.held, name).toEqual(["run"]);
    await open();
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog).toBeVisible();
    // A small move of the thumb arrives while the game runs on behind the dialog.
    await touch.move(1, x, y - 50);
    await ticksPassed(page, await ticks(page), 10);
    const behind = (await game(page)).touch;
    expect(behind, name).toEqual({ shown: true, stick: { x: 0, y: 0 }, held: [] });
    await expect(page.locator(".touch-stick")).toBeHidden();
    await touch.end();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test("REQ-065 the Door button leads into a house, the stick through its rooms, and out again", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = await load(page, "?teleport&volume=0");
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const door = page.getByRole("button", { name: "Go through the door" });
  const picnic = page.getByRole("button", { name: "Picnic" });
  const hint = page.locator("#door-hint");
  const slow = { timeout: 60_000 };
  await expect(door).toBeHidden();
  await toDoor(page);
  await expect(door).toBeVisible(slow);
  await expect(hint).toHaveText("Tap Door to go in", slow);
  await expect(picnic).toBeHidden();
  await expectCleanLayout(page);
  await door.tap();
  await phase(page, "inside");
  await expect(door).toBeHidden(slow);
  await expect(page.getByRole("button", { name: "Get in the car" })).toBeHidden();
  await expectCleanLayout(page);

  // Pushes the stick for some seconds of the game.
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const touch = fingers(await page.context().newCDPSession(page));
  const walk = async (seconds: number) => {
    const [x, y] = [width * 0.15, height * 0.8];
    await touch.start(1, x, y);
    await touch.move(1, x, y - 40);
    await ticksPassed(page, await ticks(page), seconds * 60);
    await touch.end();
    await drawnNow(page);
  };
  const rooms = await house(page);
  const way = doorWay(rooms);
  await place(page, way.x, way.z, way.heading);
  await drawnNow(page);
  const from = (await house(page)).room;
  await walk(1.5);
  const to = (await house(page)).room;
  expect(to).toBeDefined();
  expect(to).not.toBe(from);

  const { stairs } = rooms;
  if (!stairs) throw new Error("the home has no stairs");
  await place(page, (stairs.x0 + stairs.x1) / 2, stairs.z0 - 0.5, 0);
  await walk(5);
  expect((await house(page)).level).toBe(1);

  await place(page, 0, 0.9, Math.PI);
  await expect(hint).toHaveText("Tap Door to go out", slow);
  await expectCleanLayout(page);
  await door.tap();
  await phase(page, "outside");
  await expect(page.getByRole("button", { name: "Get in the car" })).toBeVisible(slow);
  expect(errors).toEqual([]);
});

test("REQ-070 the Feed button throws peanuts to the crows in the place of Pogo", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = await load(page, "?teleport&volume=0");
  await expect.poll(async () => (await game(page)).touch.shown).toBe(true);
  const feed = page.getByRole("button", { name: "Feed the crows" });
  const pogo = page.getByRole("button", { name: "Pogo stick" });
  const slow = { timeout: 90_000 };
  await expect(feed).toBeHidden();
  await expect(pogo).toBeVisible();
  // The middle of a pitch of the sports ground.
  await place(page, -2160, -378, 0);
  await expect(feed).toBeVisible(slow);
  await expect(pogo).toBeHidden();
  await expect(page.locator("#door-hint")).toHaveText("Tap Feed to feed the crows", slow);
  await expectCleanLayout(page);
  await feed.tap();
  await expect.poll(() => page.evaluate(() => window.__game?.crows?.throws), slow).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__game?.crows?.fed), slow).toBe(1);
  expect(errors).toEqual([]);
});

test("REQ-099 the Race button starts and stops a race, and the box and the result keep clear of the buttons", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await pageOnly(page);
  await load(page, "?teleport");
  await page.getByRole("button", { name: "Get in the car" }).tap();
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await atTheStart(page);
  const box = page.locator("#race");
  await expect(box).toContainText("Tap Race to start");
  await expectCleanLayout(page);
  const start = page.getByRole("button", { name: "Start the race" });
  const stop = page.getByRole("button", { name: "Stop the race" });
  await start.tap();
  await expect(stop).toBeVisible();
  await expect(box).toContainText("Gate 1 of 8");
  await expect(box).toContainText("Tap Stop to end the race");
  await expectCleanLayout(page);
  expect(inTheMiddle(page, await shownParts(page, "#race, #race-call"))).toEqual([]);
  await stop.tap();
  await expect.poll(async () => (await race(page)).track).toBeUndefined();
  await expect(start).toBeVisible();

  await start.tap();
  await go(page);
  await throughTheGates(page);
  const sheet = page.getByRole("region", { name: "Race result" });
  await expect(sheet).toBeVisible();
  // The Race button goes when the car rolls on, so all boxes are read at one moment.
  expect((await coveredControls(page)).pairs).toEqual([]);
  expect(outsideScreen(page, await shownParts(page, "#race-result, #race-result *"))).toEqual([]);
  expect(inTheMiddle(page, await shownParts(page, "#race-result"))).toEqual([]);
  await sheet.getByRole("button", { name: "Close" }).tap();
  await expect(sheet).toBeHidden();
});
