// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-071: out of the airplane always on foot, and a short tap of S (or the Call car button) brings
// the vehicle to the player.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { outsideScreen, overlappingPairs, shownParts, withoutPicture } from "./helpers/layout";
import { drawnNow, ticks, ticksPassed } from "./helpers/simTime";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

interface Spot {
  readonly x: number;
  readonly z: number;
}
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

async function load(page: Page, query: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(query);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return errors;
}

const now = (page: Page) =>
  page.evaluate(() => {
    const { mode, player, car, chute, plane, audio } = window.__game ?? {};
    if (!mode || !player || !car || !audio) throw new Error("window.__game is not set");
    return {
      ...{ mode, player: { ...player }, car: { ...car }, honks: audio.honks },
      chute: chute && { ...chute },
      plane: plane && { ...plane },
    };
  });

/** Gap from the player to the middle of the vehicle within which it counts as brought. */
const BROUGHT = 7;

const put = (page: Page, x: number, z: number, heading: number) =>
  page.evaluate(
    (at) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "walker", x: number, z: number, heading: number) => void;
      };
      __teleport("walker", at.x, at.z, at.heading);
    },
    { x, z, heading },
  );

/** One short tap of S, at once, so that a slow machine does not hold it. */
const tapS = (page: Page) =>
  page.evaluate(() => {
    for (const type of ["keydown", "keyup"]) {
      window.dispatchEvent(new KeyboardEvent(type, { code: "KeyS", cancelable: true }));
    }
    return { ...(window.__game?.car as Spot) };
  });

/** A street far from the start, where the red car is out of reach. */
const FAR = { x: -1059.66, z: 787.38, heading: -2.7095 };

test("REQ-071 high up, V leaves the airplane with a parachute and the car stays where it was", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const errors = await load(page, "./?mute=0&volume=0");
  const start = await now(page);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode).toBe("car");
  await page.keyboard.press("KeyV");
  await expect.poll(async () => (await now(page)).mode).toBe("fly");
  await ticksPassed(page, await ticks(page), 120);
  await page.keyboard.down("KeyW");
  await ticksPassed(page, await ticks(page), 120);
  await page.keyboard.up("KeyW");
  // Another vehicle from the menu does not end the flight.
  await page.keyboard.press("KeyG");
  const menu = page.getByRole("dialog", { name: "Vehicles" });
  await menu.getByText("Buggy", { exact: true }).click();
  await expect.poll(async () => (await now(page)).car.vehicle).toBe("buggy");
  await menu.getByRole("button", { name: "Close" }).click();
  await expect(menu).toBeHidden();
  expect((await now(page)).mode).toBe("fly");
  await page.keyboard.press("KeyV");
  await expect.poll(async () => (await now(page)).chute !== undefined).toBe(true);
  const high = await now(page);
  expect(high.mode).toBe("walk");
  expect(high.plane).toBeUndefined();
  // Nothing gets in, on or off while it glides. All at one moment, so that it cannot land between.
  const blocked = await page.evaluate(() => {
    for (const code of ["KeyV", "KeyF", "KeyJ", "KeyP"]) {
      for (const type of ["keydown", "keyup"]) {
        window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true }));
      }
    }
    const { mode, chute, pogo, picnic } = window.__game ?? {};
    return { mode, gliding: chute !== undefined, pogo, picnic: picnic?.state };
  });
  expect(blocked).toEqual({ mode: "walk", gliding: true, pogo: undefined, picnic: "idle" });
  await drawnNow(page);
  await page.screenshot({ path: testInfo.outputPath("parachute.png"), timeout: 60_000 });
  await page.waitForFunction(() => window.__game?.chute === undefined, null, { timeout: 120_000 });
  const landed = await now(page);
  expect(apart(landed.player, start.car)).toBeGreaterThan(15);
  expect(apart(landed.car, start.car)).toBeLessThan(0.5);
  expect(errors).toEqual([]);
});

test("REQ-071 a tap of S calls the car, which drives up with a honk; a held S walks backwards", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const errors = await load(page, "./?teleport&mute=0&volume=0");
  const start = await now(page);
  await put(page, FAR.x, FAR.z, FAR.heading);
  await ticksPassed(page, await ticks(page), 30);
  // Held, far from the car: the figure walks, and the end of it calls nothing.
  await page.keyboard.down("KeyS");
  await ticksPassed(page, await ticks(page), 60);
  await page.keyboard.up("KeyS");
  await ticksPassed(page, await ticks(page), 30);
  const back = await now(page);
  expect(apart(back.player, FAR)).toBeGreaterThan(0.5);
  expect(back.car).toMatchObject({ x: start.car.x, z: start.car.z });

  await put(page, FAR.x, FAR.z, FAR.heading);
  await ticksPassed(page, await ticks(page), 30);
  const far = await now(page);
  // Behind an open dialog S is not for the game.
  await page.keyboard.press("KeyH");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await tapS(page)).toMatchObject({ x: start.car.x, z: start.car.z });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await tapS(page);
  // It leaves its old place as soon as a way is found, which takes some pictures on a slow machine (REQ-073).
  const left = await page.waitForFunction(
    ({ x, z }) => {
      const car = window.__game?.car;
      return car && Math.hypot(car.x - x, car.z - z) > 100 ? { x: car.x, z: car.z } : undefined;
    },
    { x: start.car.x, z: start.car.z },
    { timeout: 60_000 },
  );
  const first = (await left.jsonValue()) as Spot;
  // It starts up the street.
  expect(apart(first, far.player)).toBeGreaterThan(24);
  expect(apart(first, far.player)).toBeLessThan(61);
  // Called again: it is already coming.
  await tapS(page);
  await expect(page.locator("#call-hint")).toHaveText("Your car is on its way.");
  await page.waitForFunction(
    ([count]) => (window.__game?.audio.honks ?? 0) > (count as number),
    [far.honks],
    { timeout: 120_000 },
  );
  const here = await now(page);
  expect(here.car.speed).toBe(0);
  expect(apart(here.car, far.player)).toBeLessThan(BROUGHT);
  // The taps made no step.
  expect(apart(here.player, far.player)).toBeLessThan(0.05);
  await drawnNow(page);
  await page.screenshot({ path: testInfo.outputPath("arrived.png"), timeout: 60_000 });

  // Called from a few steps away, back on its way: it is here already, and a hint says so.
  const way = apart(first, here.car);
  const beside = (from: number, to: number) => to + ((from - to) / way) * 8;
  await put(page, beside(first.x, here.car.x), beside(first.z, here.car.z), FAR.heading);
  await ticksPassed(page, await ticks(page), 30);
  await tapS(page);
  await expect(page.locator("#call-hint")).toHaveText("Your car is right here.");
  expect((await now(page)).car).toMatchObject({ x: here.car.x, z: here.car.z });
  // It stopped where the player who called it can get in.
  await put(page, far.player.x, far.player.z, FAR.heading);
  await ticksPassed(page, await ticks(page), 30);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode).toBe("car");
  expect(errors).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({
    ...{ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 },
    ...{ hasTouch: true, isMobile: true },
  });

  test("REQ-071 the Call car button shows only far from the car and brings it", async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    await withoutPicture(page);
    const errors = await load(page, "./?teleport&volume=0");
    const call = page.getByRole("button", { name: "Call your car" });
    await page.touchscreen.tap(600, 120);
    await expect(page.getByRole("button", { name: "Get in the car" })).toBeVisible();
    await expect(call).toBeHidden();
    await put(page, FAR.x, FAR.z, FAR.heading);
    await expect(call).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("call-button.png") });
    // With five walk buttons nothing covers another, on the smallest phones either.
    for (const size of [
      { width: 360, height: 640 },
      { width: 640, height: 360 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(size);
      await drawnNow(page);
      const parts = await shownParts(page, "header, footer, .touch-controls :is(button, summary)");
      expect(overlappingPairs(parts), JSON.stringify(size)).toEqual([]);
      expect(outsideScreen(page, parts), JSON.stringify(size)).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(`call-${size.width}.png`),
        timeout: 60_000,
      });
    }
    await call.tap();
    await expect(call).toBeHidden({ timeout: 120_000 });
    await expect.poll(async () => (await now(page)).car.speed).toBe(0);
    const here = await now(page);
    expect(apart(here.car, here.player)).toBeLessThan(BROUGHT);
    expect(errors).toEqual([]);
  });
});
