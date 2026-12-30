// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-052: O, the help or the touch settings open the options; car damage off keeps the car whole;
// the choices stay after a reload.
import { expect, test, type Locator, type Page } from "./helpers/test";
import { coveredControls, overlaps, withoutPicture } from "./helpers/layout";
import { holdFor, ticks, ticksPassed } from "./helpers/simTime";

const TREE = { x: -84.5, z: -97.28, heading: 0 };

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

const ready = (page: Page) =>
  page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });

async function load(page: Page, search = "") {
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    const events: WindowEventMap["car-event"]["detail"][] = [];
    Object.defineProperty(window, "carEvents", { value: events });
    window.addEventListener("car-event", ({ detail }) => events.push(detail));
  });
  await page.goto(`./${search}`);
  await ready(page);
  return errors;
}

const dialogOf = (page: Page, name = "Options") => page.getByRole("dialog", { name });
const damageBox = (page: Page) => page.getByRole("checkbox", { name: "Car damage", exact: true });
const policeBox = (page: Page) =>
  page.getByRole("checkbox", { name: "Police chases", exact: true });
const arrestBox = (page: Page) => page.getByRole("checkbox", { name: "Arrest scene", exact: true });
const mapBox = (page: Page) =>
  page.getByRole("checkbox", { name: "Map turns with me", exact: true });
const speedometerBox = (page: Page) =>
  page.getByRole("checkbox", { name: "Speedometer", exact: true });
const smoothBox = (page: Page) =>
  page.getByRole("checkbox", { name: "Smooth picture", exact: true });
const choices = (page: Page) => page.evaluate(() => ({ ...window.__game?.options }));

const car = (page: Page) =>
  page.evaluate(() => {
    const state = window.__game?.car;
    if (!state) throw new Error("window.__game is not set");
    return { ...state };
  });

const crashes = (page: Page) =>
  page.evaluate(() => {
    const { carEvents } = window as unknown as {
      carEvents: WindowEventMap["car-event"]["detail"][];
    };
    return carEvents.flatMap((event) => (event.type === "crash" ? [event.crash] : []));
  });

/** Sends the car into a tree at `kmh` and returns the crash it reports. */
async function hitTree(page: Page, kmh: number) {
  const before = (await crashes(page)).length;
  await page.evaluate(
    ({ x, z, heading, speed }) => {
      const { __teleport: teleport } = window as unknown as {
        __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      teleport("car", x, z, heading, speed);
    },
    { ...TREE, speed: kmh / 3.6 },
  );
  await expect
    .poll(async () => (await crashes(page)).length, { timeout: 60_000 })
    .toBeGreaterThan(before);
  const crash = (await crashes(page))[before];
  if (!crash) throw new Error("no crash");
  return crash;
}

// These tests look at the page and at the rules of the game, not at the 3D picture.
test.beforeEach(({ page }) => withoutPicture(page));

test("REQ-052 O opens the options, O and Esc close them, and only one overlay is open", async ({
  page,
}) => {
  const errors = await load(page);
  const options = dialogOf(page);
  const sources = page.getByRole("button", { name: "Sources", exact: true });
  await expect(options).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(sources).toBeFocused();

  await page.keyboard.press("KeyO");
  await expect(options).toBeVisible();
  await expect(options).toHaveAttribute("aria-modal", "true");
  await expect(options.getByText(/start a police chase; off, no chase starts/)).toBeVisible();
  // H and I do nothing here; W does not move the player.
  await page.keyboard.press("KeyH");
  await page.keyboard.press("KeyI");
  await expect(dialogOf(page, "Help")).toBeHidden();
  await expect(dialogOf(page, "About")).toBeHidden();
  const player = await page.evaluate(() => ({ ...window.__game?.player }));
  await holdFor(page, "KeyW", 1);
  expect(await page.evaluate(() => ({ ...window.__game?.player }))).toEqual(player);
  await page.keyboard.press("KeyO");
  await expect(options).toBeHidden();
  await expect(sources).toBeFocused();

  await page.keyboard.press("KeyO");
  await expect(options).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(options).toBeHidden();
  await expect(sources).toBeFocused();
  // Ctrl+O is the browser's.
  await page.keyboard.press("Control+KeyO");
  await expect(options).toBeHidden();

  // The Options button in the help and O there switch to the options; focus returns as before.
  for (const open of [
    () => dialogOf(page, "Help").getByRole("button", { name: "Options", exact: true }).click(),
    () => page.keyboard.press("KeyO"),
  ]) {
    await page.keyboard.press("KeyH");
    await expect(dialogOf(page, "Help")).toBeVisible();
    await open();
    await expect(dialogOf(page, "Help")).toBeHidden();
    await expect(options).toBeVisible();
    await options.getByRole("button", { name: "Close" }).click();
    await expect(options).toBeHidden();
    await expect(sources).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test("REQ-052 all options are on at first, work with the keyboard and stay after a reload", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  expect(await choices(page)).toEqual({
    carDamage: true,
    policeChases: true,
    arrestScene: true,
    mapTurns: true,
    speedometer: true,
    smoothPicture: true,
  });
  await page.keyboard.press("KeyO");
  await expect(damageBox(page)).toBeChecked();
  await expect(policeBox(page)).toBeChecked();
  await expect(arrestBox(page)).toBeChecked();
  await expect(arrestBox(page)).toHaveAccessibleDescription(/officers get out and beat you up/);
  await expect(damageBox(page)).toHaveAccessibleDescription(/crashes no longer harm your car/);
  await expect(policeBox(page)).toHaveAccessibleDescription(
    /start a police chase; off, no chase starts/,
  );

  await page.keyboard.press("Tab");
  // REQ-084, REQ-072, REQ-075: the language, the text size and the time of day stand first; the
  // arrow keys would choose another one.
  await expect(page.getByRole("radio", { name: "English", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  // REQ-104: the way to the race for two.
  await expect(page.getByRole("button", { name: "Race for two in the city" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "Automatic", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "Day", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(damageBox(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(damageBox(page)).not.toBeChecked();
  // The choice counts at once, with the dialog still open.
  expect(await choices(page)).toEqual({
    carDamage: false,
    policeChases: true,
    arrestScene: true,
    mapTurns: true,
    speedometer: true,
    smoothPicture: true,
  });
  await page.keyboard.press("Tab");
  await expect(policeBox(page)).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await expect(arrestBox(page)).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await expect(mapBox(page)).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await expect(speedometerBox(page)).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await expect(smoothBox(page)).toBeFocused();
  await expect(smoothBox(page)).toHaveAccessibleDescription(/When you stand still, it is always/);
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  expect(await choices(page)).toEqual({
    carDamage: false,
    policeChases: false,
    arrestScene: false,
    mapTurns: false,
    speedometer: false,
    smoothPicture: false,
  });

  await page.reload();
  await ready(page);
  expect(await choices(page)).toEqual({
    carDamage: false,
    policeChases: false,
    arrestScene: false,
    mapTurns: false,
    speedometer: false,
    smoothPicture: false,
  });
  await page.keyboard.press("KeyO");
  await expect(damageBox(page)).not.toBeChecked();
  await expect(policeBox(page)).not.toBeChecked();
  await expect(arrestBox(page)).not.toBeChecked();
  // The label belongs to the box: a click on its text switches it.
  await dialogOf(page).getByText("Police chases", { exact: true }).click();
  await expect(policeBox(page)).toBeChecked();
  expect(await choices(page)).toEqual({
    carDamage: false,
    policeChases: true,
    arrestScene: false,
    mapTurns: false,
    speedometer: false,
    smoothPicture: false,
  });
  expect(errors).toEqual([]);
});

test("REQ-062 the option for the turning map is on at first, counts at once and stays", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  const up = () => page.evaluate(() => window.__minimap?.up);
  const box = mapBox(page);
  expect(await choices(page)).toMatchObject({ mapTurns: true });
  await expect.poll(up, { timeout: 60_000 }).toEqual(expect.any(Number));
  await page.keyboard.press("KeyO");
  await expect(box).toBeChecked();
  await expect(box).toHaveAccessibleDescription(/Off: north stays at the top/);
  await box.click();
  // The map behind the dialog turns back at once.
  await expect.poll(up, { timeout: 60_000 }).toBeUndefined();
  await page.reload();
  await ready(page);
  expect(await choices(page)).toMatchObject({ mapTurns: false });
  await expect(
    page.getByRole("img", { name: "Map of the streets around you, north up" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("REQ-052 the game starts with the defaults and the options work when storage is blocked", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
  });
  const errors = await load(page);
  expect(await choices(page)).toEqual({
    carDamage: true,
    policeChases: true,
    arrestScene: true,
    mapTurns: true,
    speedometer: true,
    smoothPicture: true,
  });
  await page.keyboard.press("KeyO");
  await damageBox(page).click();
  await expect(damageBox(page)).not.toBeChecked();
  expect(await choices(page)).toEqual({
    carDamage: false,
    policeChases: true,
    arrestScene: true,
    mapTurns: true,
    speedometer: true,
    smoothPicture: true,
  });
  expect(errors).toEqual([]);
});

test("REQ-052 a tree crash costs nothing with car damage off and costs health with it on", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page, "?teleport");
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await page.keyboard.press("KeyO");
  await damageBox(page).click();
  await page.keyboard.press("KeyO");
  await expect(dialogOf(page)).toBeHidden();

  // 181 km/h would destroy the car.
  const free = await hitTree(page, 181);
  expect(free).toMatchObject({ kind: "tree", cost: 0, health: 100 });
  expect(free.impactSpeed * 3.6).toBeGreaterThan(150);
  await ticksPassed(page, await ticks(page), 30);
  const whole = await car(page);
  expect(whole).toMatchObject({
    health: 100,
    wreck: false,
    explosions: 0,
    scratchCount: 0,
    dentedParts: 0,
    driveFactor: 1,
    panelDebris: 0,
    glassShards: 0,
  });
  expect(new Set(Object.values(whole.panels))).toEqual(new Set(["intact"]));
  expect(new Set(Object.values(whole.glass))).toEqual(new Set(["intact"]));
  expect(new Set(Object.values(whole.wheelStages))).toEqual(new Set(["straight"]));
  // The tree still stops the car.
  expect(Math.abs(whole.speed)).toBeLessThan(10);

  // Back on, without a reload: the same tree now costs health and dents the bonnet.
  await page.keyboard.press("KeyO");
  await damageBox(page).click();
  await page.keyboard.press("KeyO");
  const costly = await hitTree(page, 60);
  expect(costly.cost).toBeGreaterThan(0);
  const dented = await car(page);
  expect(dented.health).toBe(100 - costly.cost);
  expect(dented.panels.bonnet).not.toBe("intact");
  expect(dented.dentedParts).toBeGreaterThan(0);

  // Off again: the damage from before stays, and the next crash adds nothing.
  await page.keyboard.press("KeyO");
  await damageBox(page).click();
  await page.keyboard.press("KeyO");
  // The next hit counts only after a second without contact.
  await holdFor(page, "KeyS", 2);
  const [count, worn] = [(await crashes(page)).length, await car(page)];
  await page.evaluate(() => {
    const state = window.__game?.car;
    if (!state) throw new Error("window.__game is not set");
    const ahead = [Math.sin(state.heading), Math.cos(state.heading)] as const;
    window.dispatchEvent(
      new CustomEvent("traffic-crash", {
        detail: {
          kind: "car",
          point: [state.x + 2.05 * ahead[0], state.z + 2.05 * ahead[1]],
          normal: [-ahead[0], -ahead[1]],
          impactSpeed: 100 / 3.6,
        },
      }),
    );
  });
  expect((await crashes(page)).slice(count)).toMatchObject([{ kind: "car", cost: 0 }]);
  const after = await car(page);
  expect(after.health).toBe(worn.health);
  expect(after.panels).toEqual(worn.panels);
  expect(after.glass).toEqual(worn.glass);
  // R still repairs it.
  await page.keyboard.down("KeyR");
  await expect.poll(async () => (await car(page)).health, { timeout: 60_000 }).toBe(100);
  await page.keyboard.up("KeyR");
  expect(errors).toEqual([]);
});

/** The element lies inside the screen. */
async function expectOnScreen(page: Page, locator: Locator) {
  const [box, screen] = [await locator.boundingBox(), page.viewportSize()];
  if (!box || !screen) throw new Error("no box");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(screen.width);
  expect(box.y + box.height).toBeLessThanOrEqual(screen.height);
  return box;
}

for (const [name, viewport] of [
  ["upright", { width: 360, height: 553 }],
  ["sideways", { width: 640, height: 320 }],
] as const) {
  test.describe(`a phone held ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    test("REQ-052 Game options in the touch settings opens the options, which fit the screen or scroll", async ({
      page,
    }) => {
      // 35 parts scroll into view one by one.
      test.setTimeout(300_000);
      const errors = await load(page);
      const gear = page.locator(".touch-settings summary");
      await expect(gear).toBeVisible();
      // The buttons follow the HUD box one frame later.
      await expect.poll(async () => (await coveredControls(page)).pairs).toEqual([]);
      await gear.tap();
      await expectOnScreen(page, page.locator(".touch-settings-panel"));
      const button = page.getByRole("button", { name: "Game options", exact: true });
      // The whole button shows without scrolling inside the panel.
      await expect(button).toBeInViewport({ ratio: 1 });
      const target = await expectOnScreen(page, button);
      expect(target.height).toBeGreaterThanOrEqual(48);
      for (const selector of ["header", "footer"]) {
        const hud = await page.locator(selector).boundingBox();
        if (!hud) throw new Error(`no ${selector}`);
        expect(overlaps(target, hud), selector).toBe(false);
      }
      await page.screenshot({ path: test.info().outputPath(`settings-${name}.png`) });

      await button.tap();
      const options = dialogOf(page);
      await expect(options).toBeVisible();
      await expectOnScreen(page, options);
      // Close, the button of the keys (REQ-106), the race for two (REQ-104) and its note, 6 checkboxes and 17 radio buttons (REQ-072, REQ-075, REQ-084), each with its label, and
      // 8 notes. The notes of a language and of a night that did not load are empty.
      const parts = options.locator("button, label, p:not(:empty)");
      await expect(parts).toHaveCount(35);
      const boxes = [];
      for (const part of await parts.all()) {
        const box = await part.boundingBox();
        if (!box) throw new Error("no box");
        for (const other of boxes) expect(overlaps(box, other)).toBe(false);
        boxes.push(box);
      }
      for (const label of await options.locator("label").all()) {
        expect((await label.boundingBox())?.height).toBeGreaterThanOrEqual(48);
      }
      await page.screenshot({ path: test.info().outputPath(`options-${name}.png`) });
      // What does not fit scrolls into view inside the dialog, below the bar with Close.
      const bar = await expectOnScreen(page, options.locator("form"));
      for (const part of await options.locator("label, p:not(:empty)").all()) {
        await part.scrollIntoViewIfNeeded();
        // The dialog scrolls in whole pixels; an edge may miss a fraction of one.
        await expect(part).toBeInViewport({ ratio: 0.98 });
        const box = await expectOnScreen(page, part);
        expect(overlaps(box, bar)).toBe(false);
      }
      await options.getByText("Speedometer", { exact: true }).tap();
      await expect(speedometerBox(page)).not.toBeChecked();
      await options.getByText("Speedometer", { exact: true }).tap();
      await expect(speedometerBox(page)).toBeChecked();
      await options.locator("label").first().scrollIntoViewIfNeeded();

      await options.getByText("Car damage", { exact: true }).tap();
      await expect(damageBox(page)).not.toBeChecked();
      expect(await choices(page)).toEqual({
        carDamage: false,
        policeChases: true,
        arrestScene: true,
        mapTurns: true,
        speedometer: true,
        smoothPicture: true,
      });
      await options.getByRole("button", { name: "Close" }).tap();
      await expect(options).toBeHidden();
      await expect(button).toBeFocused();

      // The Options button in the help opens them too.
      await gear.tap();
      await page.getByRole("button", { name: "Help", exact: true }).tap();
      const help = dialogOf(page, "Help");
      const [about, optionsButton, sources] = await Promise.all(
        ["About", "Options", "Sources and licences"].map((text) =>
          expectOnScreen(page, help.getByRole("button", { name: text, exact: true })),
        ),
      );
      if (!about || !optionsButton || !sources) throw new Error("no help buttons");
      // Wrapped or in one row, the buttons keep at least 8 px between them.
      const grown = { ...sources, y: sources.y - 8, x: sources.x - 8 };
      expect(overlaps(optionsButton, grown)).toBe(false);
      expect(overlaps(about, grown)).toBe(false);
      await page.screenshot({ path: test.info().outputPath(`help-${name}.png`) });
      await help.getByRole("button", { name: "Options", exact: true }).tap();
      await expect(options).toBeVisible();
      await expect(damageBox(page)).not.toBeChecked();
      expect(errors).toEqual([]);
    });
  });
}
