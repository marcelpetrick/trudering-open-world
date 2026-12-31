// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-005: holding W walks the player, and the player never enters a building footprint.
// The second test drives the walk-mode controls of the scene glue (drag, V, wheel).
import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test";
import { CAR_LENGTH, CAR_WIDTH } from "../../src/car/spec";
import { RADIUS } from "../../src/game/walker";
import { createCollider, parseCollision } from "../../src/game/collision";
import { worldFile } from "../unit/worldFile";
import { TICKS_PER_SECOND, drawnNow, holdFor, ticks, ticksPassed } from "./helpers/simTime";

const footprints = () => createCollider(parseCollision(worldFile("collision.bin.gz")), []);

test("holding W walks the player and never into a footprint", async ({ page }, testInfo) => {
  // Loading the world alone may take 30 s on a cold CI runner, when this test opens a shard.
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await expect(page.locator("#controls")).toHaveText(
    "WASD walk · Shift run · drag to look · F car · G vehicles · J pogo · P picnic · V fly · M map · H help",
  );

  const player = () => page.evaluate(() => ({ ...window.__game?.player }));
  const start = await player();
  expect(typeof start.x).toBe("number");

  const collider = footprints();
  const samples = [start];
  // Two seconds of simulated time, sampled about every 100 ms of wall-clock time.
  await page.keyboard.down("KeyW");
  const end = (await ticks(page)) + 2 * TICKS_PER_SECOND;
  while ((await ticks(page)) < end) {
    await page.waitForTimeout(100);
    samples.push(await player());
  }
  await page.keyboard.up("KeyW");
  samples.push(await player());

  for (const { x = NaN, z = NaN } of samples) {
    expect(collider.insideFootprint(x, z)).toBe(false);
  }
  const last = samples.at(-1) ?? start;
  const moved = Math.hypot((last.x ?? NaN) - (start.x ?? NaN), (last.z ?? NaN) - (start.z ?? NaN));
  // 2 s at 1.4 m/s is 2.8 m, less the stop at the car's rear bumper.
  expect(moved).toBeGreaterThan(1);

  // The straight walk from the manifest spawn meets the rear bumper.
  const car = await page.evaluate(() => window.__game?.car);
  if (!car) throw new Error("Missing parked car");
  for (const { x = NaN, z = NaN } of samples) {
    const dx = x - car.x;
    const dz = z - car.z;
    const along = dx * Math.sin(car.heading) + dz * Math.cos(car.heading);
    expect(along).toBeLessThanOrEqual(-CAR_LENGTH / 2 - RADIUS + 1e-6);
  }
  const dx = (last.x ?? NaN) - car.x;
  const dz = (last.z ?? NaN) - car.z;
  expect(dx * Math.sin(car.heading) + dz * Math.cos(car.heading)).toBeCloseTo(
    -CAR_LENGTH / 2 - RADIUS,
    4,
  );
  expect(Math.abs(dx * Math.cos(car.heading) - dz * Math.sin(car.heading))).toBeLessThan(
    CAR_WIDTH / 2,
  );

  const screenshot = await page.screenshot({ path: testInfo.outputPath("walk.png") });
  await testInfo.attach("walk", { body: screenshot, contentType: "image/png" });
  expect(errors).toEqual([]);
});

test("drag turns the walk direction, V toggles the fly camera, the wheel zooms", async ({
  page,
}) => {
  // A long route that waits for simulated time; a loaded machine draws only every few seconds.
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // The pictures are compared, and a new frame rate (REQ-029) would change them, too.
  await page.addInitScript(() => {
    window.localStorage.setItem("trudering-open-world.fps-box", "off");
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const player = async () => {
    const { x = NaN, z = NaN } = await page.evaluate(() => ({ ...window.__game?.player }));
    return { x, z };
  };
  // Holds W for simulated seconds, then lets the walker come to a stop (0.3 s).
  const holdW = async (seconds: number) => {
    await holdFor(page, "KeyW", seconds);
    await ticksPassed(page, await ticks(page), 18);
  };
  const manifest = JSON.parse(
    readFileSync(
      new URL("../../web/public/world/turnerschule/manifest.json", import.meta.url),
      "utf8",
    ),
  ) as { spawn: { player: number[] } };
  const heading = manifest.spawn.player[3] ?? NaN;

  // Dragging 300 px to the right turns the camera, and so the walk, by 300 × 0.005 rad.
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(940, 360, { steps: 10 });
  await page.mouse.up();
  const start = await player();
  await holdW(1);
  const walked = await player();
  const direction = Math.atan2(walked.x - start.x, walked.z - start.z);
  const turn = Math.atan2(
    Math.sin(direction - (heading - 1.5)),
    Math.cos(direction - (heading - 1.5)),
  );
  expect(Math.abs(turn)).toBeLessThan(0.2);

  // V: W flies the camera and leaves the player where it is.
  await drawnNow(page);
  const walkView = await page.screenshot();
  await page.keyboard.press("KeyV");
  await holdW(1);
  expect(await player()).toEqual(walked);
  await drawnNow(page);
  expect((await page.screenshot()).equals(walkView)).toBe(false);

  // V again: back to walking.
  await page.keyboard.press("KeyV");
  await holdW(0.5);
  const again = await player();
  expect(Math.hypot(again.x - walked.x, again.z - walked.z)).toBeGreaterThan(0.2);

  // The wheel zooms the walk camera out.
  await drawnNow(page);
  const near = await page.screenshot();
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, 2000);
  await drawnNow(page);
  expect((await page.screenshot()).equals(near)).toBe(false);
  expect(errors).toEqual([]);
});
