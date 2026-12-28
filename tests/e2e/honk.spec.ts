// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-086, REQ-093: B and the Horn button sound the horn of what the player uses, once for each press,
// and on the bicycle the bell. People near the player look at them. Three page loads.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { coveredControls, withoutPicture } from "./helpers/layout";
import { ticks, ticksPassed } from "./helpers/simTime";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

async function load(page: Page, query: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`./${query}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  return errors;
}

const now = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    const { started, ownHorns, lastHorn, probe } = view.audio;
    return {
      ...{ mode: view.mode, vehicle: view.car.vehicle, onPogo: view.pogo !== undefined },
      ...{ started, presses: ownHorns, last: lastHorn, starts: { ...probe?.horns } },
    };
  });

/** The code of the horns loads with the sound, after the first key. */
const hornsLoaded = (page: Page) =>
  page.evaluate(() =>
    performance.getEntriesByType("resource").some(({ name }) => name.includes("lateSounds")),
  );

const mode = async (page: Page, wanted: string) =>
  expect.poll(async () => (await now(page)).mode).toBe(wanted);

/** Chooses a vehicle in the menu, by key and mouse, while the player sits in the one before. */
async function choose(page: Page, name: string, id: string) {
  const menu = page.getByRole("dialog", { name: "Vehicles" });
  await page.keyboard.press("KeyG");
  await menu.getByRole("radio", { name }).click();
  // The bus and the bicycle load at that moment.
  await expect.poll(async () => (await now(page)).vehicle).toBe(id);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
}

test("REQ-086 B sounds the horn of each vehicle, of the airplane and of the pogo stick, once for each press", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await withoutPicture(page);
  // Chromium runs with --mute-audio, and the volume is 0.
  const errors = await load(page, "?mute=0&volume=0&teleport");
  expect((await now(page)).started).toBe(false);
  expect(await hornsLoaded(page)).toBe(false);

  // On foot there is no horn; the key only starts the sound, as every key does.
  await page.keyboard.press("KeyB");
  await expect.poll(() => hornsLoaded(page)).toBe(true);
  expect(await now(page)).toMatchObject({ presses: 0, last: undefined, starts: {} });

  const starts: Record<string, number> = {};
  /** Holds B for half a second, with the repeats that a held key sends. */
  const honk = async (id: string) => {
    const { presses } = await now(page);
    await page.keyboard.down("KeyB");
    for (let i = 0; i < 3; i++) await page.keyboard.down("KeyB");
    await ticksPassed(page, await ticks(page), 30);
    await page.keyboard.up("KeyB");
    starts[id] = (starts[id] ?? 0) + 1;
    await expect.poll(async () => (await now(page)).starts, id).toEqual(starts);
    expect(await now(page)).toMatchObject({ presses: presses + 1, last: id });
  };

  await page.keyboard.press("KeyJ");
  await expect.poll(async () => (await now(page)).onPogo).toBe(true);
  await honk("pogo");
  await page.keyboard.press("KeyJ");
  await expect.poll(async () => (await now(page)).onPogo).toBe(false);

  await page.keyboard.press("KeyF");
  await mode(page, "car");
  await honk("hatchback");
  for (const [name, id] of [
    ["Buggy", "buggy"],
    ["Tank", "tank"],
    ["School bus", "bus"],
    ["Bicycle", "bicycle"],
    ["Red car", "hatchback"],
  ] as const) {
    await choose(page, name, id);
    await honk(id);
  }

  // A key that stays down does not honk again in the airplane; the next press does.
  await page.keyboard.down("KeyB");
  await page.keyboard.press("KeyV");
  await mode(page, "fly");
  await page.keyboard.down("KeyB");
  await ticksPassed(page, await ticks(page), 10);
  await page.keyboard.up("KeyB");
  starts.hatchback = (starts.hatchback ?? 0) + 1;
  expect((await now(page)).starts).toEqual(starts);
  await honk("airplane");
  expect(starts).toEqual({
    ...{ pogo: 1, hatchback: 3, buggy: 1, tank: 1, bus: 1, bicycle: 1, airplane: 1 },
  });
  expect(errors).toEqual([]);
});

test("REQ-086 with the sound off nothing sounds or loads, and people near the car still look at it", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await withoutPicture(page);
  const errors = await load(page, "?npc=1&volume=0&teleport");
  await expect(page.locator("#sound")).toHaveText("Muted (U)");
  await page.keyboard.press("KeyF");
  await mode(page, "car");

  // The car stands 7 m beside somebody who walks. All at one moment, so that nobody walks on.
  const press = () =>
    page.evaluate(() => {
      const people = () => window.__game?.npc?.states.pedestrians ?? [];
      const person = people().find(({ state }) => state === "walk");
      if (!person) return undefined;
      const { __teleport } = window as unknown as {
        __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      const { id, x, z, heading } = person;
      const side = { x: x + 7 * Math.cos(heading), z: z - 7 * Math.sin(heading) };
      __teleport("car", side.x, side.z, heading, 0);
      for (const type of ["keydown", "keyup"])
        window.dispatchEvent(new KeyboardEvent(type, { code: "KeyB", cancelable: true }));
      return { id, after: people().find((one) => one.id === id)?.state };
    });
  let seen: Awaited<ReturnType<typeof press>>;
  await expect.poll(async () => (seen = await press())?.after).toBe("look");
  const state = () =>
    page.evaluate(
      (id) => window.__game?.npc?.states.pedestrians.find((one) => one.id === id)?.state,
      seen?.id,
    );
  // They go on after a moment.
  await expect.poll(state).not.toBe("look");

  const { presses, ...off } = await now(page);
  expect(presses).toBeGreaterThan(0);
  expect(off).toMatchObject({ last: "hatchback", started: false, starts: {} });
  expect(await hornsLoaded(page)).toBe(false);

  // The sound comes back: the presses before do not sound later, the next one does.
  await page.keyboard.press("KeyU");
  await expect.poll(() => hornsLoaded(page)).toBe(true);
  await page.keyboard.down("KeyB");
  await expect.poll(async () => (await now(page)).starts).toEqual({ hatchback: 1 });
  await page.keyboard.up("KeyB");
  expect(errors).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({
    ...{ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 },
    ...{ hasTouch: true, isMobile: true },
  });

  test("REQ-086 REQ-093 the button is a bell on the bicycle and a horn in the airplane and on the pogo stick", async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    await withoutPicture(page);
    await page.addInitScript(([key, id]) => localStorage.setItem(key, id), [
      VEHICLE_STORAGE_KEY,
      "bicycle",
    ] as const);
    const errors = await load(page, "?mute=0&volume=0");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.touchscreen.tap(600, 120);
    await expect(button("Pogo stick")).toBeVisible();
    await expect(button("Horn")).toBeHidden();
    await expect(button("Bell")).toBeHidden();

    /** Taps the button and waits for its sound. */
    const tap = async (name: string, starts: Readonly<Record<string, number>>) => {
      await expect(button(name)).toBeVisible();
      await expect.poll(async () => (await coveredControls(page)).pairs).toEqual([]);
      await page.screenshot({ path: info.outputPath(`${name}-${Object.keys(starts).length}.png`) });
      const { width, height } = (await button(name).boundingBox()) ?? { width: 0, height: 0 };
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(48);
      await button(name).tap();
      await expect.poll(async () => (await now(page)).starts).toEqual(starts);
    };
    await expect.poll(() => hornsLoaded(page)).toBe(true);
    await button("Pogo stick").tap();
    await tap("Horn", { pogo: 1 });
    await button("Get off the pogo stick").tap();
    await page.locator('[data-touch-mode="walk"] [data-touch-button="enterCar"]').tap();
    await mode(page, "car");
    await expect(button("Horn")).toBeHidden();
    await tap("Bell", { pogo: 1, bicycle: 1 });
    await page.locator('[data-touch-mode="car"] [data-touch-button="exitCar"]').tap();
    await button("Start the toy airplane").tap();
    await mode(page, "fly");
    await expect(button("Bell")).toBeHidden();
    await tap("Horn", { pogo: 1, bicycle: 1, airplane: 1 });
    expect(errors).toEqual([]);
  });
});
