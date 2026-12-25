// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-081: each vehicle leaves tracks on a lawn of the built game, and none on hard ground.
import { MAX_CALLS } from "./helpers/budget";
import { drive, load, teleport, type Pose } from "./helpers/police";
import { ticks, ticksPassed } from "./helpers/simTime";
import { expect, test, type Page } from "./helpers/test";

/** A grass pitch in the west of the sports ground, with 60 m of free lawn ahead. */
const LAWN: Pose = { x: -2190, z: -440, heading: Math.PI + 0.36 };
/** A straight street, and the paved yard of the Turnerschule. */
const STREET: Pose = { x: 101.8, z: -761.5, heading: 1.3118 };
const YARD: Pose = { x: -46, z: -19, heading: 2.2 };

const state = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    const { car, jumps, render } = view;
    const { surface, vehicle, speed } = car;
    return { ...jumps, surface, vehicle, speed, calls: render.calls };
  });

/** Rolls on with the speed of the start for `steps` steps. */
async function roll(page: Page, from: Pose, kmh: number, steps: number) {
  await teleport(page, from, kmh);
  await ticksPassed(page, await ticks(page), steps);
  return state(page);
}

/** The map of the soft ground is read when the player first drives. Then the car stands still. */
async function mapIsRead(page: Page) {
  await roll(page, LAWN, 10, 30);
  await expect.poll(async () => (await state(page)).softGround, { timeout: 60_000 }).toBe(1);
  await teleport(page, LAWN);
}

test("REQ-081 the red car, the buggy and the tank leave tracks on a lawn", async ({
  page,
  allowed,
}) => {
  test.setTimeout(240_000);
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  const errors = await load(page);
  await drive(page);
  await mapIsRead(page);
  // A big picture stops the page while it is decoded, so a worker reads the map.
  expect(workers.filter((url) => url.includes("softGroundWorker"))).toHaveLength(1);
  // Without it, tracks are darker where they cross.
  const stencil = await page.evaluate(
    () => document.querySelector("canvas")?.getContext("webgl2")?.getContextAttributes()?.stencil,
  );
  expect(stencil).toBe(true);
  for (const vehicle of ["hatchback", "buggy", "tank"] as const) {
    await teleport(page, LAWN);
    await page.keyboard.press("KeyG");
    await page.locator(`#vehicles input[value="${vehicle}"]`).click();
    await page.keyboard.press("KeyG");
    const before = await state(page);
    expect(before.vehicle).toBe(vehicle);
    const after = await roll(page, LAWN, 36, 60);
    // Up to 10 m in pieces of 0.5 m, on two sides; engine braking takes a part of the way.
    expect(after.tracks - before.tracks, vehicle).toBeGreaterThan(20);
    expect(after.tyreMarks, vehicle).toBe(0);
    expect(after.calls, vehicle).toBeLessThanOrEqual(MAX_CALLS);
  }
  expect(errors).toEqual([]);
  // REQ-080: after an error in the effects nothing fades the tracks any more, so they go at once.
  allowed.push("effects");
  await page.evaluate(() => window.__guard?.breakNext?.("effects"));
  await expect.poll(async () => (await state(page)).tracks, { timeout: 60_000 }).toBe(0);
});

test("REQ-081 no vehicle leaves tracks on the street and in a paved yard", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  await drive(page);
  await mapIsRead(page);
  // The tracks of the lawn stay for a minute; the new ones would be more.
  const { tracks, speed } = await state(page);
  // A car that still rolls would lay more pieces after the count.
  expect(speed).toBe(0);
  const street = await roll(page, STREET, 36, 60);
  expect(street.surface).toBe("carriageway");
  expect(street.tracks).toBeLessThanOrEqual(tracks);
  const yard = await roll(page, YARD, 15, 60);
  // For the wheels the yard is no road, as a lawn; only the map tells them apart.
  expect([yard.surface, yard.softGround]).toEqual(["other", 0]);
  expect(yard.tracks).toBeLessThanOrEqual(tracks);
  expect(yard.tyreMarks).toBe(0);
  expect(errors).toEqual([]);
});
