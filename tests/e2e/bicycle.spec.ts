// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-093: the bicycle is there at the start when it was chosen before. The player sits on it for
// all to see, rides, leans, brakes, rings and gets off, and a hedge stops it. One page load.
import { expect, test, type Page } from "./helpers/test";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { drawnNow, drawnSince, holdFor, ticks } from "./helpers/simTime";

/** The middle of a hedge is 12 m ahead of here, and the way to it is free. */
const HEDGE = { x: -29.961, z: -59.046, heading: 2.2273 };
const SLOW = { timeout: 60_000 };
const TURQUOISE = 0x1f9e9a;

const game = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    return {
      ...{ mode: view.mode, player: { ...view.player }, car: { ...view.car } },
      ...{ horn: view.audio.lastHorn, ownHorns: view.audio.ownHorns },
      broken: view.broken.things.map(({ kind }) => kind),
      render: { ...view.render },
    };
  });
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

test.use({ viewport: { width: 800, height: 500 } });

test("REQ-093 the bicycle: there at the start, get on, ride, lean, brake, ring, get off, and a hedge stops it", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  await page.addInitScript(([key, id]) => localStorage.setItem(key, id), [
    VEHICLE_STORAGE_KEY,
    "bicycle",
  ] as const);
  await page.goto("./?teleport");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  const before = await game(page);
  expect(before.car).toMatchObject({ vehicle: "bicycle", colour: TURQUOISE, health: 100 });

  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await expect(page.locator("#mode")).toHaveText("Bicycle · 0 km/h");
  // Nothing on it breaks, so there is no bar for its health.
  await expect(page.locator("#car-health")).toBeHidden();

  // Along the street and round a bend.
  await holdFor(page, "KeyW", 4);
  const rolling = await game(page);
  expect(rolling.car.speed * 3.6).toBeGreaterThan(8);
  await page.keyboard.down("KeyA");
  await holdFor(page, "KeyW", 1);
  await drawnNow(page);
  await page.screenshot({ path: info.outputPath("bend.png"), timeout: 60_000 });
  await page.keyboard.up("KeyA");
  const bent = await game(page);
  expect(bent.car.heading - rolling.car.heading).toBeGreaterThan(0.2);
  expect(bent.render.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(bent.render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);

  // Only a press of the bell sounds like one.
  expect(bent.horn).toBeUndefined();
  await page.keyboard.press("KeyB");
  expect((await game(page)).horn).toBe("bicycle");

  await page.keyboard.down("Space");
  await expect
    .poll(async () => Math.abs((await game(page)).car.speed), { timeout: 60_000 })
    .toBeLessThan(0.1);
  await page.keyboard.up("Space");

  // The rider stands beside it, and nobody sits on it.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("walk");
  await drawnSince(page, (await ticks(page)) + 45);
  await page.screenshot({ path: info.outputPath("off.png"), timeout: 60_000 });
  const off = await game(page);
  expect(apart(off.player, off.car)).toBeLessThan(1.5);
  // On foot there is no bell.
  const { ownHorns } = off;
  await page.keyboard.press("KeyB");
  expect((await game(page)).ownHorns).toBe(ownHorns);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");

  // Full speed into a hedge: it stands, the bicycle stops before it, and the rider stays on.
  await page.keyboard.down("KeyW");
  await page.evaluate(({ x, z, heading }) => {
    const { __teleport } = window as unknown as {
      __teleport: (who: "car", ...pose: readonly number[]) => void;
    };
    __teleport("car", x, z, heading, 6);
  }, HEDGE);
  await expect.poll(async () => apart((await game(page)).car, HEDGE), SLOW).toBeGreaterThan(8);
  await expect.poll(async () => (await game(page)).car.speed, SLOW).toBeLessThan(0.5);
  await drawnSince(page, (await ticks(page)) + 30);
  await page.screenshot({ path: info.outputPath("hedge.png"), timeout: 60_000 });
  await page.keyboard.up("KeyW");
  const stopped = await game(page);
  expect(stopped).toMatchObject({ mode: "car", broken: [], car: { health: 100, wreck: false } });
  expect(apart(stopped.car, HEDGE)).toBeLessThan(12);
});
