// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-064, A-63: the speedometer shows while driving and flying, tells the truth, covers nothing
// and goes with its option; the odometer stays after a reload.
import { expect as expectNow, test, type Page } from "./helpers/test";
import { VEHICLES } from "../../src/car/spec";
import { ODOMETER_STORAGE_KEY } from "../../src/ui/odometer";
import type { SpeedometerState } from "../../src/ui/speedometer";
import { outsideScreen, overlappingPairs, shownParts, withoutPicture } from "./helpers/layout";
import { drawnSince, holdFor, ticks, ticksPassed } from "./helpers/simTime";

/** The dial comes, moves and goes with the next drawn frame; a slow machine needs seconds for it. */
const expect = expectNow.configure({ timeout: 60_000 });

async function load(page: Page, search = "?teleport") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`./${search}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  return errors;
}

const dial = (page: Page) => page.locator("#speedometer");
const live = (page: Page, part: string) => dial(page).locator(`[data-live="${part}"]`);

/** The dial, the HUD line and the game, read in the same instant. */
const read = (page: Page) =>
  page.evaluate(() => {
    const [state, game] = [window.__speedometer, window.__game];
    if (!state || !game) throw new Error("no speedometer or no game");
    const label = document.querySelector(".mode-speed")?.getBoundingClientRect();
    return {
      ...({ ...state } satisfies SpeedometerState),
      car: game.car.speed * 3.6,
      gear: game.car.gear,
      plane: (game.plane?.speed ?? 0) * 3.6,
      line: document.querySelector("#mode")?.textContent,
      lineWidth: label?.width,
      needle: document.querySelector<HTMLElement>('[data-live="needle"]')?.style.rotate,
      number: document.querySelector('[data-live="speed"]')?.textContent,
    };
  });

/** Runs the game for some steps, so that the damped needle comes to rest, and draws a frame. */
async function settle(page: Page, count = 60) {
  const from = await ticks(page);
  await ticksPassed(page, from, count);
  // The dial moves only with a drawn frame.
  await drawnSince(page, from + count);
}

/** Keeps the car at its place with this speed in km/h until the next call. */
async function hold(page: Page, kmh: number | undefined) {
  await page.evaluate((speed) => {
    const store = window as unknown as {
      __hold?: number | undefined;
      __at?: { x: number; z: number; heading: number };
      __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
    };
    const game = window.__game;
    if (!game) throw new Error("no game");
    if (store.__hold !== undefined) cancelAnimationFrame(store.__hold);
    store.__hold = undefined;
    if (speed === undefined) return;
    const { x, z, heading } = game.car;
    const at = (store.__at ??= { x, z, heading });
    const again = () => {
      store.__teleport("car", at.x, at.z, at.heading, speed / 3.6);
      store.__hold = requestAnimationFrame(again);
    };
    again();
  }, kmh);
}

test("REQ-064 the dial shows the speed while driving, once for the eye, and not on foot", async ({
  page,
}) => {
  test.setTimeout(400_000);
  const errors = await load(page);
  await expect(dial(page)).toBeHidden();
  await page.keyboard.press("KeyF");
  await expect(dial(page)).toBeVisible();
  await expect(dial(page)).toHaveAttribute("aria-hidden", "true");
  await settle(page, 5);
  expect(await read(page)).toMatchObject({
    ...{ speed: 0, needle: "-135deg", number: "0" },
    // Screen readers and tests still find the speed in the HUD line; the eye does not.
    ...{ line: "Car · 0 km/h", lineWidth: 1 },
  });

  await hold(page, 50);
  await settle(page);
  const town = await read(page);
  // A slow frame lets the car roll for up to half a second, so the car itself is the measure.
  expect(town.speed).toBeGreaterThan(40);
  expect(Math.abs(town.speed - town.car)).toBeLessThan(4);
  // 50 of 220 km/h on a scale of 270 degrees.
  expect(parseFloat(town.needle ?? "")).toBeCloseTo(-135 + (270 * town.speed) / 220, 0);
  expect(Number(town.number)).toBe(Math.round(town.speed));
  await hold(page, 200);
  await settle(page);
  expect((await read(page)).speed).toBeGreaterThan(180);

  // The dial changes only with a drawn frame: else each change waits for a GPU that is behind.
  // This needs the 3D picture: without it the GPU keeps up, and the game skips no frame.
  // From a standstill, so the car hits nothing meanwhile.
  await hold(page, 0);
  await settle(page);
  await hold(page, undefined);
  await page.keyboard.down("KeyW");
  const changes = await page.evaluate(
    () =>
      new Promise<{ drawn: number; between: number }>((resolve) => {
        const seen = { drawn: 0, between: 0 };
        const now = () => [window.__speedometer?.writes ?? 0, window.__game?.drawn.frames ?? 0];
        const end = (window.__game?.ticks ?? 0) + 120;
        let [writes, frames] = now();
        const look = () => {
          const [nextWrites, nextFrames] = now();
          if (nextWrites !== writes) seen[nextFrames === frames ? "between" : "drawn"] += 1;
          [writes, frames] = [nextWrites, nextFrames];
          if ((window.__game?.ticks ?? 0) >= end && seen.drawn > 0) resolve(seen);
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
  await page.keyboard.up("KeyW");
  expect(changes.between).toBe(0);

  // In reverse the speed is positive and the gear is R.
  await hold(page, -14);
  await settle(page);
  const back = await read(page);
  expect(back.car).toBeLessThan(0);
  expect(back.speed).toBeGreaterThan(10);
  await expect(live(page, "gear")).toHaveText("R");

  // At rest nothing is written any more.
  await hold(page, 0);
  await settle(page);
  await hold(page, undefined);
  await settle(page, 20);
  const { writes } = await read(page);
  await settle(page, 60);
  expect((await read(page)).writes).toBe(writes);

  await page.keyboard.press("KeyF");
  await expect(dial(page)).toBeHidden();
  expect((await read(page)).line).toBe("Walk");
  expect(errors).toEqual([]);
});

test("REQ-064 a crash makes the needle fall at once", async ({ page }) => {
  test.setTimeout(400_000);
  await withoutPicture(page);
  await load(page);
  await page.keyboard.press("KeyF");
  await expect(dial(page)).toBeVisible();
  await hold(page, 45);
  await settle(page);
  expect((await read(page)).speed).toBeGreaterThan(40);
  await hold(page, undefined);
  // The tree of options.spec.ts holds up to 50 km/h. The page looks at the first frame drawn after
  // the hit, however many steps that frame has.
  const after = await page.evaluate(
    () =>
      new Promise<{ car: number; dial: number }>((resolve) => {
        const { __teleport: teleport } = window as unknown as {
          __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
        };
        teleport("car", -84.5, -97.28, 0, 45 / 3.6);
        let hit = Infinity;
        const look = () => {
          const [game, state] = [window.__game, window.__speedometer];
          if (game && game.car.health < 100) hit = Math.min(hit, game.ticks);
          if (game && state && game.drawn.ticks >= hit)
            resolve({ car: Math.abs(game.car.speed) * 3.6, dial: state.speed });
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
  expect(after.car).toBeLessThan(25);
  // Without the fall the needle would still be near 45: it is never far behind the car.
  expect(after.dial).toBeLessThan(after.car + 12);
});

test("REQ-064 the option takes the dial away, gives the HUD line its speed back and is kept", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await withoutPicture(page);
  const errors = await load(page);
  await page.keyboard.press("KeyF");
  await expect(dial(page)).toBeVisible();
  await page.keyboard.press("KeyO");
  const box = page.getByRole("checkbox", { name: "Speedometer", exact: true });
  await expect(box).toBeChecked();
  await box.click();
  await page.keyboard.press("Escape");
  await expect(dial(page)).toBeHidden();
  expect((await read(page)).line).toBe("Car · 0 km/h");
  expect((await read(page)).lineWidth).toBeGreaterThan(30);
  await page.reload();
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Car · 0 km/h");
  await expect(dial(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test("REQ-064 the odometer counts the driven way, stays after a reload and starts at 0 with a broken value", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await withoutPicture(page);
  await load(page);
  await page.evaluate((key) => localStorage.setItem(key, "🚗 1e9"), ODOMETER_STORAGE_KEY);
  // The page stores nothing when it closes, because nobody has driven.
  await page.reload();
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  await page.keyboard.press("KeyF");
  await expect(live(page, "total")).toHaveText("0.0 km");
  const from = await page.evaluate(() => ({ ...window.__game?.car }));
  await holdFor(page, "KeyW", 3);
  await page.keyboard.down("Space");
  await expect.poll(async () => Math.abs((await read(page)).car), { timeout: 60_000 }).toBe(0);
  await page.keyboard.up("Space");
  await settle(page, 5);
  const to = await page.evaluate(() => ({ ...window.__game?.car }));
  const way = Math.hypot((to.x ?? 0) - (from.x ?? 0), (to.z ?? 0) - (from.z ?? 0));
  const driven = await read(page);
  expect(way).toBeGreaterThan(5);
  expect(driven.total / way).toBeGreaterThan(0.85);
  expect(driven.total / way).toBeLessThan(1.15);
  expect(driven.trip).toBe(driven.total);
  // Moving the car without driving it does not count.
  await hold(page, 0);
  await settle(page, 5);
  await hold(page, undefined);
  expect((await read(page)).total).toBeCloseTo(driven.total, 0);

  await page.reload();
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  const later = await read(page);
  expect(later.total).toBe(Math.floor(driven.total));
  expect(later.trip).toBe(0);
});

test("REQ-064 the airplane shows its airspeed on a scale of its own", async ({ page }) => {
  test.setTimeout(400_000);
  await withoutPicture(page);
  const errors = await load(page);
  await page.keyboard.press("KeyV");
  await expect(dial(page)).toBeVisible();
  await expect(dial(page).getByText("airspeed")).toBeVisible();
  await expect(live(page, "gear")).toHaveCount(0);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await read(page)).speed, { timeout: 60_000 }).toBeGreaterThan(60);
  await page.keyboard.up("KeyW");
  const now = await read(page);
  // 270 degrees for 180 km/h.
  expect(parseFloat(now.needle ?? "")).toBeCloseTo(-135 + (270 * now.speed) / 180, 0);
  await page.keyboard.press("KeyV");
  await expect(dial(page)).toBeHidden();
  expect(errors).toEqual([]);
});

/** Everything on the page that the dial must not cover, with the banners that come and go. */
const PARTS = [
  ...["header", "footer", "#minimap", "#mission", "#mission-result", "#police-banner"],
  ...["#speed-trap-notice", ".touch-controls :is(button, summary)"],
].join(", ");

/** Shows or hides the banner of a police chase and the notice of a speed camera. */
async function banners(page: Page, shown: boolean) {
  await page.evaluate((on) => {
    const banner = document.querySelector("#police-banner");
    const notice = document.querySelector("#speed-trap-notice");
    if (!banner || !notice) throw new Error("no banners");
    banner.textContent = on ? "Polizei: Bitte anhalten!" : "";
    notice.textContent = "Blitzer: 157 km/h";
    // The game hides the notice in each frame, so a rule of the page has to win.
    document.querySelector("#test-notice")?.remove();
    if (!on) return;
    const style = document.createElement("style");
    style.id = "test-notice";
    style.textContent = "#speed-trap-notice { display: block !important; }";
    document.head.append(style);
  }, shown);
}

/** The form of the dial at this size; fails when it covers a part or leaves the screen. */
async function expectClear(page: Page, label: string) {
  // The buttons follow a HUD box of a new height one frame later, and the dial follows them.
  for (let frame = 0; frame < 3; frame++) await settle(page, 1);
  const { place } = await read(page);
  await banners(page, true);
  for (let frame = 0; frame < 3; frame++) await settle(page, 1);
  const parts = await shownParts(page, `${PARTS}, #speedometer`);
  // It has room for the banners before they come, so it does not jump.
  expect((await read(page)).place, label).toEqual(place);
  await banners(page, false);
  const names = parts.map(({ name }) => name);
  expect(names, label).toEqual(
    expect.arrayContaining(["header", "footer", "police-banner", "speed-trap-notice"]),
  );
  const pairs = overlappingPairs(parts).filter((pair) => pair.includes("speedometer"));
  expect(pairs, label).toEqual([]);
  const own = parts.filter(({ name }) => name === "speedometer");
  expect(outsideScreen(page, own), label).toEqual([]);
  return { kind: place?.kind, shown: own.length === 1 };
}

for (const [key, vehicle] of [
  ["KeyF", "car"],
  ["KeyV", "airplane"],
] as const) {
  test(`REQ-064 on a desktop from 640 x 480 up the full dial of the ${vehicle} covers nothing, with and without the map`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await withoutPicture(page);
    const errors = await load(page);
    await page.keyboard.press(key);
    await expect(dial(page)).toBeVisible();
    for (const map of ["on", "off"]) {
      for (const [width, height] of [
        // Here the notices hang over the dial: it keeps its size when the second one comes.
        [640, 480],
        [800, 600],
        [1024, 768],
        [1920, 1080],
      ] as const) {
        await page.setViewportSize({ width, height });
        const label = `${key}, ${width} x ${height}, map ${map}`;
        expect(await expectClear(page, label), label).toEqual({ kind: "full", shown: true });
      }
      await page.keyboard.press("KeyN");
    }
    expect(errors).toEqual([]);
  });
}

test("REQ-063 REQ-064 the big map hides the dial, also in a window with room beside the map", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await withoutPicture(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = await load(page);
  await page.keyboard.press("KeyF");
  await expect(dial(page)).toBeVisible();
  await page.keyboard.press("KeyM");
  const map = page.getByRole("dialog", { name: "Map", exact: true });
  await expect(map).toBeVisible();
  const box = await map.boundingBox();
  // The dial would fit there: it is at most 200 px wide.
  expect(1920 - (box?.x ?? 0) - (box?.width ?? 0)).toBeGreaterThan(250);
  await expect(dial(page)).toBeHidden();
  await page.keyboard.press("KeyM");
  await expect(map).toBeHidden();
  await expect(dial(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe("on a touch screen", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("REQ-064 a smaller dial or only the number covers nothing, upright and sideways", async ({
    page,
  }) => {
    test.setTimeout(400_000);
    await withoutPicture(page);
    const errors = await load(page);
    const tap = (name: string) => page.getByRole("button", { name, exact: true }).tap();
    const kinds: Record<string, unknown> = {};
    for (const enter of ["Get in the car", "Start the toy airplane"]) {
      if (enter !== "Get in the car") await tap("Get out of the car");
      await tap(enter);
      await expect(dial(page)).toBeVisible();
      for (const map of ["off", "on"]) {
        for (const [width, height] of [
          [390, 844],
          [390, 664],
          [360, 640],
          [844, 390],
          [750, 340],
          [640, 360],
          [834, 1194],
          [1194, 834],
        ] as const) {
          await page.setViewportSize({ width, height });
          const label = `${enter}, ${width} x ${height}, map ${map}`;
          const { kind, shown } = await expectClear(page, label);
          // On the smallest phone a wide font can leave no room; then the HUD line shows the speed
          // (A-63). It never shows in both places or in none.
          const line = page.locator("body:not(.speedometer-shown) .mode-speed");
          await expect(line, label).toHaveCount(shown ? 0 : 1);
          if (!shown) await expect(line, label).toHaveText(/\d+ km\/h/);
          if (width > 360) expect(shown, label).toBe(true);
          kinds[label] = kind;
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await tap("Map");
      }
    }
    console.log(`Speedometer: ${JSON.stringify(kinds)}`);
    expect(kinds["Get in the car, 390 x 844, map off"]).toBe("small");
    // The two rows of pedals leave it more room (REQ-079); a wide font takes some of it.
    expect(["tiny", "compact"]).toContain(kinds["Get in the car, 360 x 640, map on"]);
    // One step smaller with a wide font.
    expect(["small", "tiny"]).toContain(kinds["Get in the car, 844 x 390, map on"]);
    expect(kinds["Get in the car, 834 x 1194, map on"]).toBe("full");
    expect(errors).toEqual([]);
  });
});

test.describe("on a small phone", () => {
  test.use({ viewport: { width: 375, height: 553 }, hasTouch: true, isMobile: true });

  test("REQ-064 the HUD box with an errand does not get taller, so the round buttons stay clear", async ({
    page,
  }) => {
    test.setTimeout(400_000);
    await withoutPicture(page);
    await load(page);
    await page.getByRole("button", { name: "Get in the car" }).tap();
    await expect(dial(page)).toBeVisible();
    await expect(page.locator("#mission")).toBeVisible();
    // The same text with and without the speed, measured in the same instant.
    const { short, long } = await page.evaluate(() => {
      const height = () => document.querySelector("header")?.getBoundingClientRect().height;
      const short = height();
      document.body.classList.remove("speedometer-shown");
      const long = height();
      document.body.classList.add("speedometer-shown");
      return { short, long };
    });
    expect(long).toBeGreaterThan(0);
    expect(short).toBeLessThanOrEqual(long ?? 0);
  });
});

test("REQ-064 each vehicle has its own scale", async ({ page }) => {
  test.setTimeout(400_000);
  await withoutPicture(page);
  await load(page);
  await page.keyboard.press("KeyF");
  for (const [{ name }, last] of VEHICLES.map(
    (spec, index) => [spec, [220, 160, 80][index]] as const,
  )) {
    await page.keyboard.press("KeyG");
    await page.getByRole("radio", { name }).check();
    await page.keyboard.press("Escape");
    await expect(dial(page).locator(".number").last()).toHaveText(String(last));
    await expect(dial(page).locator(".number.limit")).toHaveText("50");
  }
});
