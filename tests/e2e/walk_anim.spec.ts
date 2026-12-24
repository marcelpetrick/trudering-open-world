// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-025, REQ-043, owner 2026-12-15: "the walking animation is ugly". Walks, runs and stands the jointed figure
// in side view and keeps a screenshot of each pose. The unit tests in tests/unit/character/
// measure foot slide, cadence and the blends; this test checks the figure in the real game.
import { expect, test, type Page } from "@playwright/test";
import { MAX_CALLS } from "./helpers/budget";
import { drawnSince } from "./helpers/simTime";

/** Simulation steps (60 Hz) without movement that count as standing: 0.5 s. */
const STILL_TICKS = 30;
/** Simulation steps after the stop until the idle pose is checked: 1 s (the fade is 0.25 s). */
const SETTLE_TICKS = 60;

async function player(page: Page) {
  const state = await page.evaluate(() => {
    const game = window.__game;
    return game && { ...game.player, ticks: game.ticks };
  });
  if (!state) throw new Error("window.__game is not set");
  return state;
}

test("the figure walks, runs and stands in side view within the frame budget", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  // Zoom the walk camera in on the figure.
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, -700);
  await drawnSince(page, (await player(page)).ticks);

  const shoot = async (name: string) => {
    const body = await page.screenshot({ path: testInfo.outputPath(`anim_${name}.png`) });
    await testInfo.attach(name, { body, contentType: "image/png" });
    const { calls } = await page.evaluate(() => ({ ...window.__game?.render }));
    expect(calls).toBeLessThanOrEqual(MAX_CALLS);
  };
  // The pose of the first frame drawn at or after the given simulation step.
  const pose = async (tick: number) => {
    await drawnSince(page, tick);
    const figure = await page.evaluate(() => window.__game?.figure);
    expect(figure).toBeDefined();
    expect(figure?.pelvis).toBeGreaterThanOrEqual(0.75);
    expect(figure?.pelvis).toBeLessThan(0.95);
    return figure?.elbow ?? NaN;
  };

  // Software WebGL can simulate slower than real time, so wait for distances and simulation
  // steps, never for wall-clock time.
  const walkedFrom = async (from: { x: number; z: number }, metres: number) => {
    await page.waitForFunction(
      ([x, z, d]) => {
        const p = window.__game?.player;
        return p !== undefined && Math.hypot(p.x - x, p.z - z) >= d;
      },
      [from.x, from.z, metres] as const,
      { timeout: 30_000 },
    );
    return player(page);
  };

  // A strafes to the camera's left: the figure turns and walks across the view.
  const start = await player(page);
  await page.keyboard.down("KeyA");
  const walking = await walkedFrom(start, 2);
  const walkElbow = await pose(walking.ticks);
  expect(walkElbow).toBeLessThan(0.6);
  await shoot("walk");
  // Run back the same way: 58 m to the left stands a wall, and the figure walks on while a slow
  // machine takes the picture.
  await page.keyboard.up("KeyA");
  await page.keyboard.down("Shift");
  await page.keyboard.down("KeyD");
  const running = await walkedFrom(await player(page), 4);
  expect(await pose(running.ticks)).toBeGreaterThan(walkElbow + 0.5);
  await shoot("run");
  await page.keyboard.up("Shift");
  await page.keyboard.up("KeyD");

  // Standing: the player stops, the feet settle and the figure breathes. Standing means no
  // movement over STILL_TICKS simulation steps; a stalled page also shows equal positions.
  let stood = await player(page);
  let still = stood;
  for (let tries = 0; tries < 200 && still.ticks - stood.ticks < STILL_TICKS; tries++) {
    await page.waitForTimeout(100);
    still = await player(page);
    if (still.x !== stood.x || still.z !== stood.z) stood = still;
  }
  expect(still.ticks - stood.ticks).toBeGreaterThanOrEqual(STILL_TICKS);
  expect(await pose(stood.ticks + SETTLE_TICKS)).toBeCloseTo(0.15, 2);
  await shoot("idle");
  const after = await player(page);
  expect({ x: after.x, z: after.z }).toEqual({ x: stood.x, z: stood.z });
  expect(errors).toEqual([]);
});
