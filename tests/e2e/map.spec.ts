// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: M opens the big map over the game; a click sets a goal, and both maps show the route to
// it. The next stop of a running errand goes first. On a phone a tap on the minimap opens the map.
import { expect, test, type Locator, type Page } from "./helpers/test";
import type { Place } from "../../src/missions/places";
import type { MapsState } from "../../src/ui/maps";
import { withoutPicture } from "./helpers/layout";
import { drawnNow, holdFor, ticks, ticksPassed } from "./helpers/simTime";

/** A slow machine draws a frame only every few seconds, and the route takes some frames. */
const SLOW = { timeout: 120_000 };

async function load(page: Page, search = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`./${search}`);
  await page.waitForFunction(() => window.__ready === true, null, SLOW);
  return errors;
}

const dialogOf = (page: Page, name = "Map") => page.getByRole("dialog", { name, exact: true });
const bigMap = (page: Page) => page.locator("#big-map");

async function state(page: Page): Promise<MapsState> {
  const map = await page.evaluate(() => window.__map && { ...window.__map });
  if (!map) throw new Error("window.__map is not set");
  return map;
}

/** The view after the next frame. */
async function viewOf(page: Page) {
  await drawnNow(page);
  const { view } = await state(page);
  if (!view) throw new Error("the map was never open");
  return view;
}

async function openMap(page: Page) {
  await page.keyboard.press("KeyM");
  await expect(dialogOf(page)).toBeVisible();
  // Until the next frame, the map is as it was when it closed.
  await drawnNow(page);
  await expect.poll(async () => (await state(page)).sharp, SLOW).toBe(true);
}

/** A point of the map as shares of its width and height, on the page. */
async function point(map: Locator, x: number, y: number) {
  const box = await map.boundingBox();
  if (!box) throw new Error("no map");
  return { x: box.x + x * box.width, y: box.y + y * box.height };
}

/** Saves the map as it is, in the widest view and in the closest one around the player. */
async function pictures(page: Page, name: string) {
  const save = async (view: string) => {
    await drawnNow(page);
    await expect.poll(async () => (await state(page)).sharp, SLOW).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`marks-${name}-${view}.png`) });
  };
  await save("open");
  for (let step = 0; step < 8; step++) await page.keyboard.press("-");
  await save("widest");
  await page.keyboard.press("Home");
  for (let step = 0; step < 12; step++) await page.keyboard.press("+");
  await save("closest");
  // The closest view of the map (src/map/view.ts).
  expect((await viewOf(page)).scale).toBe(4);
}

// The maps are parts of the page of their own; the 3D picture behind them only takes time.
test.beforeEach(({ page }) => withoutPicture(page));

test("REQ-063 M opens the big map, M and Esc close it, and only one overlay is open", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  const map = dialogOf(page);
  await expect(map).toBeHidden();
  const sources = page.getByRole("button", { name: "Sources", exact: true });
  await page.keyboard.press("Tab");
  await expect(sources).toBeFocused();

  // A held key is let go: the player stands still behind the map.
  await page.keyboard.down("KeyW");
  await page.keyboard.press("KeyM");
  await expect(map).toBeVisible();
  await expect(map).toHaveAttribute("aria-modal", "true");
  await expect(map.getByRole("button", { name: "Close" })).toBeFocused();
  await ticksPassed(page, await ticks(page), 60);
  const place = () => page.evaluate(() => ({ ...window.__game?.player }));
  const stands = await place();
  await ticksPassed(page, await ticks(page), 60);
  expect(await place()).toEqual(stands);
  await page.keyboard.up("KeyW");

  // The other keys belong to the map.
  for (const key of ["KeyH", "KeyI", "KeyO", "KeyN"]) await page.keyboard.press(key);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  expect(await page.evaluate(() => window.__minimap?.shown)).toBe(true);
  await page.keyboard.press("KeyM");
  await expect(map).toBeHidden();
  await expect(sources).toBeFocused();

  await page.keyboard.press("KeyM");
  await expect(map).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(map).toBeHidden();
  await page.keyboard.press("Control+KeyM");
  await expect(map).toBeHidden();

  // The Map button in the help and M there switch to the map.
  for (const open of [
    () => dialogOf(page, "Help").getByRole("button", { name: "Map", exact: true }).click(),
    () => page.keyboard.press("KeyM"),
  ]) {
    await page.keyboard.press("KeyH");
    await expect(dialogOf(page, "Help")).toBeVisible();
    await open();
    await expect(dialogOf(page, "Help")).toBeHidden();
    await expect(map).toBeVisible();
    await map.getByRole("button", { name: "Close" }).click();
    await expect(map).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test("REQ-063 the wheel, the buttons and the keys zoom, drag and arrows move, a button centres", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = await load(page);
  await openMap(page);
  const map = bigMap(page);
  const start = await viewOf(page);
  const player = await page.evaluate(() => ({ ...window.__game?.player }));
  expect(start.x).toBeCloseTo(player.x ?? NaN, 3);
  expect((await state(page)).labels).toBeGreaterThan(50);

  const at = await point(map, 0.75, 0.5);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -500);
  const near = await viewOf(page);
  expect(near.scale).toBeCloseTo(start.scale * Math.exp(0.75), 6);
  // The place under the pointer stays there; the browser reports whole pixels for the wheel.
  const { size } = await state(page);
  const under = ({ x, scale }: typeof near) => x + size.width / 4 / scale;
  expect(Math.abs(under(near) - under(start))).toBeLessThan(1 / start.scale);
  await page.keyboard.press("-");
  expect((await viewOf(page)).scale).toBeCloseTo(near.scale / 1.5, 6);
  await dialogOf(page).getByRole("button", { name: "Zoom in" }).click();
  expect((await viewOf(page)).scale).toBeCloseTo(near.scale, 6);

  const before = await viewOf(page);
  const [from, to] = [await point(map, 0.5, 0.5), await point(map, 0.4, 0.6)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  const dragged = await viewOf(page);
  expect(dragged.x).toBeCloseTo(before.x + (0.1 * size.width) / near.scale, 1);
  expect(dragged.z).toBeCloseTo(before.z - (0.1 * size.height) / near.scale, 1);
  // A drag sets no goal.
  expect((await state(page)).goal).toBeUndefined();
  await page.keyboard.press("ArrowLeft");
  expect((await viewOf(page)).x).toBeCloseTo(dragged.x - 80 / near.scale, 3);
  await dialogOf(page).getByRole("button", { name: "Centre on me" }).click();
  expect((await viewOf(page)).x).toBeCloseTo(player.x ?? NaN, 3);

  // A click on the mark of a shop means the place in front of its door, not the ground below. A
  // shop alone within 60 m stands at its true place on the map.
  await page.keyboard.press("KeyM");
  await openMap(page);
  const { places } = (await (await page.request.get("./world/turnerschule/shops.json")).json()) as {
    places: Place[];
  };
  const now = await viewOf(page);
  const away = (one: Place, x: number, z: number) => Math.hypot(one.x - x, one.z - z);
  const [shop] = places
    .filter((one) => places.every((two) => two === one || away(two, one.x, one.z) > 60))
    .sort((one, two) => away(one, now.x, now.z) - away(two, now.x, now.z));
  if (!shop) throw new Error("no shop stands alone");
  const share = (metres: number, pixels: number) => 0.5 + (metres * now.scale) / pixels;
  const mark = await point(
    map,
    share(shop.x - now.x, size.width),
    share(shop.z - now.z, size.height),
  );
  await page.mouse.click(mark.x + 6, mark.y + 6);
  await drawnNow(page);
  expect((await state(page)).goal).toMatchObject({ ...shop.visit });
  await page.mouse.click(mark.x + 6, mark.y + 6);
  await drawnNow(page);
  expect((await state(page)).goal).toBeUndefined();
  await pictures(page, "desktop");
  expect(errors).toEqual([]);
});

test("REQ-063 a click sets a goal with the way to it on both maps, a second one takes it away", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const errors = await load(page, "?teleport");
  await openMap(page);
  const goal = await point(bigMap(page), 0.3, 0.35);
  await page.mouse.click(goal.x, goal.y);
  await expect(dialogOf(page).getByRole("status")).toHaveText(/^Goal set/);
  await expect.poll(async () => (await state(page)).guide?.metres, SLOW).toBeGreaterThan(300);
  await expect(page.locator("#map-way")).toHaveText(
    /^Your goal: \d+ m · next: .*(straße|weg|Straße)/,
  );
  const found = await state(page);
  expect(found.own).toBe(true);
  const last = found.guide?.points.at(-1);
  expect(last?.x).toBeCloseTo(found.goal?.x ?? NaN, 6);
  await expect.poll(async () => (await state(page)).sharp, SLOW).toBe(true);
  await page.screenshot({ path: test.info().outputPath("map-route.png") });

  // The minimap marks the goal too, and the way gets shorter as the player walks along it.
  await page.keyboard.press("KeyM");
  await drawnNow(page);
  expect(await page.evaluate(() => window.__minimap?.goal)).toBeDefined();
  const ahead = found.guide?.points[1];
  if (!ahead) throw new Error("the way has no corner");
  // Off the way by more than 30 m: a new way starts at the new place.
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await page.evaluate(() => {
    const { __teleport: teleport } = window as unknown as {
      __teleport: (who: "car", x: number, z: number, heading: number) => void;
    };
    const car = window.__game?.car;
    if (car) teleport("car", car.x + 150, car.z - 120, 0);
  });
  const nearWay = async () => {
    const [{ guide }, car] = [
      await state(page),
      await page.evaluate(() => ({ x: window.__game?.car.x ?? 0, z: window.__game?.car.z ?? 0 })),
    ];
    return guide ? Math.hypot(guide.at.x - car.x, guide.at.z - car.z) : Infinity;
  };
  await expect.poll(nearWay, SLOW).toBeLessThan(5);

  await openMap(page);
  const { view, size, goal: own } = await state(page);
  if (!view || !own) throw new Error("no goal");
  const box = await bigMap(page).boundingBox();
  if (!box) throw new Error("no map");
  await page.mouse.click(
    box.x + size.width / 2 + (own.x - view.x) * view.scale,
    box.y + size.height / 2 + (own.z - view.z) * view.scale,
  );
  await expect(dialogOf(page).getByRole("status")).toHaveText("Goal taken away.");
  await drawnNow(page);
  expect((await state(page)).goal).toBeUndefined();
  expect(errors).toEqual([]);
});

test("REQ-063 the next stop of the errand is the goal, and the own goal waits", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const errors = await load(page);
  await openMap(page);
  const own = await point(bigMap(page), 0.7, 0.7);
  await page.mouse.click(own.x, own.y);
  await expect.poll(async () => (await state(page)).own, SLOW).toBe(true);
  await page.keyboard.press("KeyM");
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await state(page)).own, SLOW).toBe(false);
  await openMap(page);
  const target = await page.evaluate(() => window.__game?.missions?.target);
  if (!target) throw new Error("no errand");
  await expect.poll(async () => (await state(page)).guide?.metres, SLOW).toBeGreaterThan(100);
  await expect(page.locator("#map-way")).toContainText(target.name, SLOW);
  await expect(page.locator("#map-way")).toContainText("your own goal waits");
  const { view, size, goal } = await state(page);
  expect(goal).toMatchObject({ x: target.x, z: target.z });
  // The map opens with the player and the goal in view.
  if (!view || !goal) throw new Error("no view");
  expect(Math.abs(goal.x - view.x) * view.scale).toBeLessThan(size.width / 2);
  expect(Math.abs(goal.z - view.z) * view.scale).toBeLessThan(size.height / 2);
  await page.mouse.click(own.x, own.y);
  await expect(dialogOf(page).getByRole("status")).toHaveText(/next stop of the errand/);
  expect(errors).toEqual([]);
});

test("REQ-063 the keyboard alone sets a goal in the middle of the map", async ({ page }) => {
  test.setTimeout(240_000);
  await load(page);
  await openMap(page);
  await bigMap(page).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const { x, z } = await viewOf(page);
  const { goal } = await state(page);
  expect(goal?.x).toBeCloseTo(x, 3);
  expect(goal?.z).toBeCloseTo(z, 3);
});

for (const [name, viewport] of [
  ["upright", { width: 375, height: 553 }],
  ["sideways", { width: 750, height: 340 }],
] as const) {
  test.describe(`a phone held ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    test("REQ-063 a tap on the minimap opens the big map; pinch zooms it and a tap sets a goal", async ({
      page,
    }) => {
      test.setTimeout(400_000);
      const errors = await load(page);
      await page.getByRole("button", { name: "Map", exact: true }).tap();
      await expect(page.locator("#minimap")).toBeVisible();
      await drawnNow(page);
      const yaw = await page.evaluate(() => window.__game?.orbit.yaw);
      await page.locator("#minimap").tap();
      const map = dialogOf(page);
      await expect(map).toBeVisible();
      expect(await page.evaluate(() => window.__game?.orbit.yaw)).toBe(yaw);
      await expect.poll(async () => (await state(page)).sharp, SLOW).toBe(true);

      // Everything is on the screen, and the buttons are large enough for a finger.
      for (const part of await map.locator("button, #map-way, canvas, small").all()) {
        const box = await part.boundingBox();
        if (!box) throw new Error("a part has no box");
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      }
      for (const button of await map.getByRole("button").all()) {
        expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(48);
      }
      const box = await bigMap(page).boundingBox();
      expect(box?.height).toBeGreaterThan(viewport.height * 0.45);

      const before = await viewOf(page);
      const middle = await point(bigMap(page), 0.5, 0.5);
      const cdp = await page.context().newCDPSession(page);
      const fingers = (type: "touchStart" | "touchMove" | "touchEnd", apart?: number) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints:
            apart === undefined
              ? []
              : [
                  { id: 1, x: middle.x - apart, y: middle.y },
                  { id: 2, x: middle.x + apart, y: middle.y },
                ],
        });
      await fingers("touchStart", 40);
      await fingers("touchMove", 60);
      await fingers("touchMove", 80);
      await fingers("touchEnd");
      expect((await viewOf(page)).scale).toBeCloseTo(before.scale * 2, 1);
      expect((await state(page)).goal).toBeUndefined();

      const goal = await point(bigMap(page), 0.25, 0.25);
      await page.touchscreen.tap(goal.x, goal.y);
      await expect
        .poll(async () => (await state(page)).guide?.points.length, SLOW)
        .toBeGreaterThan(1);
      await page.screenshot({ path: test.info().outputPath(`map-${name}.png`) });
      await pictures(page, name);
      await map.getByRole("button", { name: "Close" }).tap();
      await expect(map).toBeHidden();
      // The stick still works after the map.
      await holdFor(page, "KeyW", 0.5);
      expect(errors).toEqual([]);
    });
  });
}
