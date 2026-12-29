// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-006: F gets into the red car within 4 m, W drives it, F gets out beside it.
// REQ-009: the Sources button opens the dialog with every dataset credit.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "./helpers/test";
import { sirenCredit } from "../../src/audio/credits";
import { CAR_LENGTH, CAR_WIDTH } from "../../src/car/spec";
import { createCollider, parseCollision } from "../../src/game/collision";
import { RADIUS } from "../../src/game/walker";
import { lookTextureCredits } from "../../src/look/credits";
import { starCredit } from "../../src/night/credits";
import { TEXTURE_CREDITS } from "../../src/roads/credits";
import { treeCredits } from "../../src/trees/credits";
import { worldFile } from "../unit/worldFile";
import { drawnNow, ticks, ticksPassed } from "./helpers/simTime";

const footprints = () => createCollider(parseCollision(worldFile("collision.bin.gz")), []);

async function load(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  return errors;
}

async function state(page: Page) {
  const game = await page.evaluate(() => {
    const view = window.__game;
    return view && { mode: view.mode, player: { ...view.player }, car: { ...view.car } };
  });
  if (!game) throw new Error("window.__game is not set");
  return game;
}

test("F gets into the red car, W drives it, F gets out beside it", async ({ page }, testInfo) => {
  // A long route that waits for distances; with the road meshes it nears 30 s on CI.
  test.setTimeout(120_000);
  const errors = await load(page);
  const start = await state(page);
  expect(start.mode).toBe("walk");
  await expect(page.locator("#mode")).toHaveText("Walk");

  // The player spawns about 2 m behind the car's rear bumper.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("car");
  await expect(page.locator("#mode")).toHaveText("Car · 0 km/h");
  await expect(page.locator("#controls")).toHaveText(
    "W/S drive · A/D steer · Shift boost · Space handbrake · R repair · B horn · F leave · G vehicles · V fly · M map · H help",
  );

  // V flies from the car and ends on foot beside it; F does nothing while flying.
  await page.keyboard.press("KeyV");
  await expect.poll(async () => (await state(page)).mode).toBe("fly");
  await expect(page.locator("#mode")).toHaveText("Fly");
  await page.keyboard.press("KeyF");
  expect((await state(page)).mode).toBe("fly");
  const left = (await state(page)).car;
  await page.keyboard.press("KeyV");
  await expect.poll(async () => (await state(page)).mode).toBe("walk");
  // On a slow machine the airplane is already high, and the parachute takes its time.
  await expect
    .poll(() => page.evaluate(() => window.__game?.chute === undefined), { timeout: 60_000 })
    .toBe(true);
  expect((await state(page)).car).toEqual(left);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("car");
  const seat = (await state(page)).player;

  // Three seconds of simulated time: a loaded machine simulates slower than the wall clock.
  await page.keyboard.down("KeyW");
  await ticksPassed(page, await ticks(page), 180);
  const driving = await state(page);
  // No picture before W goes up: it can take many seconds, and the car would drive away.
  await page.keyboard.up("KeyW");
  await expect(page.locator("#mode")).toHaveText(/^Car · [1-9]\d* km\/h$/);
  expect(driving.car.speed).toBeGreaterThan(0);
  expect(Math.hypot(driving.car.x - start.car.x, driving.car.z - start.car.z)).toBeGreaterThan(3);
  // The player stays where they got in while the car drives.
  expect(driving.player).toEqual(seat);

  // F while the car still rolls: the player gets out, the car brakes to a stop by itself.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("walk");
  await expect(page.locator("#mode")).toHaveText("Walk");
  await expect.poll(async () => (await state(page)).car.speed, { timeout: 60_000 }).toBe(0);
  const parked = await state(page);
  const screenshot = await page.screenshot({ path: testInfo.outputPath("parked.png") });
  await testInfo.attach("parked", { body: screenshot, contentType: "image/png" });
  expect(footprints().insideFootprint(parked.player.x, parked.player.z)).toBe(false);
  // The player stands beside the car's path (half width 0.9 m plus the capsule), and the
  // car rolled on along its heading before it stopped (the door is 0.4 m ahead of its centre).
  const sin = Math.sin(parked.car.heading);
  const cos = Math.cos(parked.car.heading);
  const dx = parked.player.x - parked.car.x;
  const dz = parked.player.z - parked.car.z;
  const side = Math.abs(dx * cos - dz * sin);
  const along = dx * sin + dz * cos;
  expect(side).toBeGreaterThan(CAR_WIDTH / 2 + RADIUS);
  expect(side).toBeLessThan(CAR_WIDTH / 2 + RADIUS + 0.5);
  expect(along).toBeLessThan(-1);
  expect(parked.car.heading).toBe(start.car.heading);

  // The car keeps its pose after the player gets out.
  await ticksPassed(page, await ticks(page), 30);
  expect((await state(page)).car).toEqual(parked.car);
  expect(errors).toEqual([]);
});

test("the car drives over 100 m and stops at a real wall with W held", async ({ page }) => {
  // Under load a frame can pass 0.5 s, and the game drops the time beyond it, so game time runs
  // slower than wall time; the waits below are generous for that.
  test.setTimeout(120_000);
  // 112 m normal approach to collision.bin ring 7241, edge 56 (zero-based).
  const start = { x: -38.062760783666604, z: -77.42172964357057, heading: 0.6796721337932522 };
  const wall = { x: 32.33350086212158, z: 9.689500093460083 };
  const sin = Math.sin(start.heading);
  const cos = Math.cos(start.heading);
  const collider = footprints();
  expect(collider.insideFootprint(wall.x + sin, wall.z + cos)).toBe(true);
  await page.route("**/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: {
        ...manifest,
        spawn: {
          player: [start.x - 4 * sin, 0, start.z - 4 * cos, start.heading],
          car: [start.x, 0, start.z, start.heading],
        },
      },
    });
  });
  const errors = await load(page);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("car");

  await page.keyboard.down("KeyW");
  try {
    await expect
      .poll(
        async () => {
          const { car } = await state(page);
          return {
            travelled: Math.hypot(car.x - start.x, car.z - start.z),
            speed: car.speed,
          };
        },
        { timeout: 50_000 },
      )
      .toEqual({ travelled: expect.closeTo(109.95, 4), speed: 0 });
    const stopped = (await state(page)).car;
    expect(stopped.x).toBeCloseTo(31.045, 3);
    expect(stopped.z).toBeCloseTo(8.095, 3);
    expect(stopped.heading).toBe(start.heading);
    expect(collider.insideFootprint(stopped.x, stopped.z)).toBe(false);
    for (const along of [-CAR_LENGTH / 2, CAR_LENGTH / 2]) {
      for (const side of [-CAR_WIDTH / 2, CAR_WIDTH / 2]) {
        expect(
          collider.insideFootprint(
            stopped.x + along * sin + side * cos,
            stopped.z + along * cos - side * sin,
          ),
        ).toBe(false);
      }
    }
    await ticksPassed(page, await ticks(page), 30);
    // The car stays put; only the count of flying glass shards changes while they land.
    const still = (car: typeof stopped) => ({ ...car, glassShards: 0 });
    expect(still((await state(page)).car)).toEqual(still(stopped));
  } finally {
    await page.keyboard.up("KeyW");
  }
  expect(errors).toEqual([]);
});

test("the Sources dialog matches the manifest and restores keyboard focus", async ({ page }) => {
  const errors = await load(page);
  const manifest = JSON.parse(
    readFileSync(
      new URL("../../web/public/world/turnerschule/manifest.json", import.meta.url),
      "utf8",
    ),
  ) as { attribution: { what: string; text: string; licence: string; url: string }[] };
  const button = page.getByRole("button", { name: "Sources" });
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Sources and licences" });
  await expect(dialog).toBeVisible();
  // Every shipped dataset and texture and the stars (REQ-075) have their own credit and link.
  const attribution = [
    ...manifest.attribution,
    ...TEXTURE_CREDITS,
    ...treeCredits,
    ...lookTextureCredits,
    starCredit,
  ];
  for (const { what, text, licence, url } of attribution) {
    const name = { name: what, exact: true };
    await expect(dialog.getByRole("link", name)).toHaveAttribute("href", url);
    await expect(
      dialog.getByRole("listitem").filter({ has: page.getByRole("link", name) }),
    ).toHaveText(`${what} — ${text} (${licence})`);
  }
  // The licence of a credit is a link too, as CC BY 4.0 asks for the siren.
  const siren = dialog
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: sirenCredit.what, exact: true }) });
  await expect(siren.getByRole("link", { name: "CC BY 4.0", exact: true })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by/4.0/",
  );
  // Every entry links its source and its licence.
  await expect(dialog.getByRole("listitem").getByRole("link")).toHaveCount(
    2 * (await dialog.getByRole("listitem").count()),
  );
  await expect(dialog.getByRole("link", { name: "three.js", exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: "Trudering Open World", exact: true }),
  ).toBeVisible();
  // The licence texts of the code ship with the game, as the MIT licence asks.
  for (const [licence, texts] of [
    [
      "MIT",
      [
        /Copyright .*three\.js authors/,
        /Copyright .*Kapoulkine/,
        /Copyright .*Vite/,
        /Permission is hereby/,
      ],
    ],
    ["GPL-3.0-or-later", [/GNU GENERAL PUBLIC LICENSE\s+Version 3/]],
    // The licence of the stars asks for its text and the copyright line beside the data.
    ["BSD-3-Clause", [/Copyright .*Frohn/, /Redistribution and use in source and binary forms/]],
  ] as const) {
    const link = dialog.getByRole("link", { name: licence, exact: true }).first();
    const answer = await page.request.get(
      new URL((await link.getAttribute("href")) ?? "", page.url()).href,
    );
    expect(answer.status()).toBe(200);
    const body = await answer.text();
    for (const text of texts) expect(body).toMatch(text);
  }
  await expect(dialog.getByRole("listitem")).toHaveCount(
    // Seven engines, the lever, siren, voice and three crow recordings (src/audio/credits.ts),
    // three.js, meshoptimizer and the game itself.
    attribution.length + 16,
  );

  await page.keyboard.press("KeyF");
  expect((await state(page)).mode).toBe("walk");

  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("car");
  await expect(dialog).toBeHidden();
  // Focus is still on Sources, but after a game key Space is the handbrake and Enter
  // gets out: neither presses the button.
  await expect(button).toBeFocused();
  await page.keyboard.press("Space");
  await expect(dialog).toBeHidden();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await state(page)).mode).toBe("walk");
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test("the shadow follows a short drive and the walker's visibility", async ({ page }) => {
  // The mover shadow is set when a frame is drawn, and a loaded machine draws a frame only
  // every few seconds: each check waits for a frame drawn after the state it compares.
  test.setTimeout(120_000);
  await load(page);
  const shadow = async () => {
    await drawnNow(page);
    return page.evaluate(() => window.__game?.shadow);
  };
  const initial = (await state(page)).car;
  expect(await shadow()).toEqual({
    x: initial.x,
    z: initial.z,
    heading: initial.heading,
    walkerVisible: true,
  });

  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("car");
  expect(await shadow()).toEqual({
    x: initial.x,
    z: initial.z,
    heading: initial.heading,
    walkerVisible: false,
  });
  // Drive a few metres and stop. The walker spawned about 4 m behind the car, so the whole
  // drive stays under the 12 m that re-centre the shadow camera.
  const travelled = (car: { x: number; z: number }) =>
    Math.hypot(car.x - initial.x, car.z - initial.z);
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => travelled((await state(page)).car), { timeout: 30_000, intervals: [50] })
    .toBeGreaterThan(0.5);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("Space");
  await expect.poll(async () => (await state(page)).car.speed, { timeout: 30_000 }).toBe(0);
  await page.keyboard.up("Space");
  const stopped = (await state(page)).car;
  expect(travelled(stopped)).toBeLessThan(7);
  expect(await shadow()).toEqual({
    x: stopped.x,
    z: stopped.z,
    heading: stopped.heading,
    walkerVisible: false,
  });

  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await state(page)).mode).toBe("walk");
  const parked = (await state(page)).car;
  expect(await shadow()).toEqual({
    x: parked.x,
    z: parked.z,
    heading: parked.heading,
    walkerVisible: true,
  });
});
