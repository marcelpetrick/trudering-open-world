// SPDX-License-Identifier: GPL-3.0-or-later
// Owner 2026-12-15: each crash into a tree costs 10 % health; at 0 % the car explodes, the
// player is thrown out unharmed, and after the wreck has burnt out a new car stands at the spawn.
import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

/** A free 7 m run up to a real trunk of the slice (tree at x -84.5, z -94.9), facing +z. */
const START = { x: -84.5, z: -101.9, heading: 0 };

type CarView = NonNullable<Window["__game"]>["car"];
type CaptureWindow = Window & {
  car3Flash?: string;
  car3Events?: WindowEventMap["car-event"]["detail"][];
};

async function car(page: Page): Promise<CarView> {
  const state = await page.evaluate(() => window.__game?.car);
  if (!state) throw new Error("window.__game is not set");
  return state;
}

async function openCar(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("**/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: {
        ...manifest,
        spawn: {
          player: [START.x, 0, START.z - 4, START.heading],
          car: [START.x, 0, START.z, START.heading],
        },
      },
    });
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30_000 });
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Car · 0 km/h");
  return errors;
}

/** Frames the nose while the fly camera holds the car still. */
async function showFront(page: Page) {
  await page.keyboard.press("KeyV");
  await expect(page.locator("#mode")).toHaveText("Fly");
  await waitForDraws(page, 2);
  await page.mouse.move(450, 470);
  await page.mouse.down();
  await page.mouse.move(735, 510, { steps: 8 });
  await page.mouse.up();
  await waitForDraws(page, 8);
}

/** Count actual draws so SwiftShader presents the new camera and state before capture. */
async function waitForDraws(page: Page, count: number) {
  await page.evaluate(async (draws) => {
    let last = window.__game?.shadow;
    while (draws > 0) {
      await new Promise((done) => requestAnimationFrame(done));
      const current = window.__game?.shadow;
      if (current !== last) draws--;
      last = current;
    }
  }, count);
}

/** Drives into the trunk until the health drops, then backs up to the start and stops. */
async function crashOnce(page: Page, before: number): Promise<number> {
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => (await car(page)).health, { timeout: 30_000, intervals: [10] })
    .toBeLessThan(before);
  await page.keyboard.up("KeyW");
  const after = (await car(page)).health;
  if (after === 0) return after;
  await page.keyboard.down("KeyS");
  await expect
    .poll(async () => (await car(page)).z, { timeout: 30_000, intervals: [10] })
    .toBeLessThan(START.z + 0.5);
  await page.keyboard.up("KeyS");
  await page.keyboard.down("Space");
  await expect
    .poll(async () => (await car(page)).speed, { timeout: 10_000, intervals: [10] })
    .toBe(0);
  await page.keyboard.up("Space");
  return after;
}

test("ten tree crashes take the health from 100 % to 0 %, then the car explodes and respawns", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => {
    const capture = window as CaptureWindow;
    capture.car3Events = [];
    window.addEventListener("car-event", ({ detail }) => capture.car3Events?.push(detail));
    const fenceSync = WebGL2RenderingContext.prototype.fenceSync;
    WebGL2RenderingContext.prototype.fenceSync = function (condition, flags) {
      // Take the first complete blast frame from the drawing buffer before it is cleared.
      if (
        capture.car3Flash === undefined &&
        capture.__game?.car.wreck &&
        capture.__game.mode === "walk" &&
        capture.__game.effects.glow >= 49 &&
        this.canvas instanceof HTMLCanvasElement
      ) {
        capture.car3Flash = this.canvas.toDataURL("image/png");
      }
      return fenceSync.call(this, condition, flags);
    };
  });
  const errors = await openCar(page);
  const meter = page.locator("#car-health");
  await expect(meter).toHaveAttribute("aria-valuenow", "100");
  await expect(meter).toContainText("Health 100 %");

  const steps: number[] = [];
  let health = 100;
  while (health > 0 && steps.length < 12) {
    health = await crashOnce(page, health);
    steps.push(health);
    if (health === 70) {
      await showFront(page);
      await page.screenshot({ path: testInfo.outputPath("car3_dented.png") });
      await page.keyboard.press("KeyV");
      await expect(meter).toHaveAttribute("aria-valuenow", "70");
    }
    if (health === 40 || health === 20) {
      await expect.poll(async () => page.evaluate(() => window.__game?.effects.glow)).toBe(0);
      await expect
        .poll(async () => page.evaluate(() => window.__game?.effects.particles ?? 0))
        .toBeGreaterThan(0);
    }
    if (health === 10) {
      await expect(meter).toContainText("Health 10 %");
      await showFront(page);
      await expect
        .poll(async () => page.evaluate(() => window.__game?.effects.glow ?? 0), {
          timeout: 10_000,
        })
        .toBeGreaterThan(0);
      await page.screenshot({ path: testInfo.outputPath("car3_burning.png") });
      await page.keyboard.press("KeyV");
      await expect(meter).toHaveAttribute("aria-valuenow", "10");
    }
  }
  expect(steps).toEqual([90, 80, 70, 60, 50, 40, 30, 20, 10, 0]);

  // The explosion throws the player out into walk mode, beside the burning wreck.
  const wreck = await car(page);
  expect(wreck.explosions).toBe(1);
  expect(wreck.wreck).toBe(true);
  await expect(page.locator("#mode")).toHaveText("Walk");
  await expect(meter).toBeHidden();
  const player = await page.evaluate(() => window.__game?.player);
  const away = Math.hypot((player?.x ?? NaN) - wreck.x, (player?.z ?? NaN) - wreck.z);
  expect(away).toBeGreaterThanOrEqual(2.9);
  expect(away).toBeLessThanOrEqual(4.6);
  const flash = await page.waitForFunction(() => (window as CaptureWindow).car3Flash);
  const data = await flash.jsonValue();
  const png = Buffer.from((data as string).split(",")[1] ?? "", "base64");
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  await writeFile(testInfo.outputPath("car3_explosion.png"), png);

  // F does not get into a wreck.
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Walk");

  // The wreck burns for 8 s, then a new car stands at the spawn with full health.
  await expect
    .poll(async () => (await car(page)).respawns, { timeout: 60_000, intervals: [100] })
    .toBe(1);
  const fresh = await car(page);
  expect(fresh).toMatchObject({ x: START.x, z: START.z, heading: START.heading, speed: 0 });
  expect(fresh.health).toBe(100);
  expect(fresh.wreck).toBe(false);
  await expect
    .poll(async () => page.evaluate(() => window.__game?.shadow))
    .toMatchObject({ x: START.x, z: START.z, walkerVisible: true });
  // Turn the walking camera from the crash site towards the new car at the spawn.
  const at = await page.evaluate(() => window.__game?.player);
  if (!player || !at) throw new Error("player is missing");
  const ejectionYaw = Math.atan2(wreck.x - player.x, wreck.z - player.z) + Math.PI / 6;
  const facingSpawn = Math.atan2(START.x - at.x, START.z - at.z);
  const turn = Math.atan2(Math.sin(ejectionYaw - facingSpawn), Math.cos(ejectionYaw - facingSpawn));
  await page.mouse.move(640, 450);
  await page.mouse.down();
  await page.mouse.move(640 + turn / 0.005, 465, { steps: 6 });
  await page.mouse.up();
  await waitForDraws(page, 3);
  await page.screenshot({ path: testInfo.outputPath("car3_respawn.png") });
  const events = await page.evaluate(() => (window as CaptureWindow).car3Events);
  const crashes = events?.flatMap((event) => (event.type === "crash" ? [event.crash] : []));
  expect(crashes?.map(({ kind, health, cost }) => [kind, health, cost])).toEqual(
    steps.map((health) => ["tree", health, 10]),
  );
  expect(events?.map(({ type }) => type)).toEqual([
    ...Array<string>(10).fill("crash"),
    "explode",
    "respawn",
  ]);
  expect(errors).toEqual([]);
});

test("traffic crashes damage a parked car and its wreck timer runs during fly mode", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await openCar(page);
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Walk");
  const player = await page.evaluate(() => window.__game?.player);
  const hits = await page.evaluate(() => {
    const health = [];
    for (let count = 0; count < 20; count++) {
      window.dispatchEvent(
        new CustomEvent("traffic-crash", {
          detail: { kind: "car", point: [-83.6, -101.9], normal: [-1, 0], impactSpeed: 6 },
        }),
      );
      health.push(window.__game?.car.health);
    }
    return health;
  });
  expect(hits).toEqual(Array.from({ length: 20 }, (_, index) => 95 - index * 5));
  expect(await page.evaluate(() => window.__game?.player)).toEqual(player);
  expect((await car(page)).wreck).toBe(true);
  await page.keyboard.press("KeyV");
  await expect(page.locator("#mode")).toHaveText("Fly");
  await expect.poll(async () => (await car(page)).respawns, { timeout: 30_000 }).toBe(1);
  expect((await car(page)).health).toBe(100);
  await expect(page.locator("#mode")).toHaveText("Fly");
});
