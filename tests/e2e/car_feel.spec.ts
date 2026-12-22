// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-006: the car accelerates through its gears, brakes and stops like a sporty hatchback
// (top speed 200 km/h, owner 2026-12-15).
import { expect, test, type Page } from "@playwright/test";
import { CHASE_BASE_FOV } from "../../src/car/camera";
import { stepCar } from "../../src/car/physics";
import { redHatchback } from "../../src/car/spec";

const KMH_50 = 50 / 3.6;
/**
 * The car's spawn on the Turnerstraße carriageway, where REQ-006 applies unchanged (off the road
 * the drive force is halved, REQ-027). car_surface.spec.ts checks that the run to 50 km/h from
 * here stays on the carriageway.
 */
const START = { x: -83.16047013745579, z: -88.89093815658724, heading: -0.9087856784207163 };

async function openCar(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const sin = Math.sin(START.heading);
  const cos = Math.cos(START.heading);
  await page.route("**/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: {
        ...manifest,
        spawn: {
          player: [START.x - 4 * sin, 0, START.z - 4 * cos, START.heading],
          car: [START.x, 0, START.z, START.heading],
        },
      },
    });
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Car · 0 km/h");
  return errors;
}

async function car(page: Page) {
  const state = await page.evaluate(() => window.__game?.car);
  if (!state) throw new Error("window.__game is not set");
  return state;
}

/**
 * Metres a car from rest drives in the 60 Hz simulation until it reaches `speed` (m/s),
 * interpolated between the two steps around it.
 */
function simulatedDistanceAt(speed: number): number {
  let state = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
  let previous = state;
  while (state.speed < speed) {
    previous = state;
    state = stepCar(state, { throttle: 1, steer: 0, brake: false, handbrake: false });
  }
  const share = (speed - previous.speed) / (state.speed - previous.speed);
  return previous.z + share * (state.z - previous.z);
}

test("W from rest accelerates along the simulated curve to 50 km/h in a high-revving first gear", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors = await openCar(page);
  const origin = await car(page);
  const rest = await page.screenshot({ path: testInfo.outputPath("car2_parked.png") });
  await testInfo.attach("parked", { body: rest, contentType: "image/png" });

  await page.keyboard.down("KeyW");
  // About two seconds in, the nose is up and the car is still pulling.
  await expect
    .poll(async () => (await car(page)).speed, { timeout: 30_000, intervals: [10] })
    .toBeGreaterThan(5);
  const accelerating = await page.screenshot({
    path: testInfo.outputPath("car2_accelerating.png"),
  });
  await testInfo.attach("accelerating", { body: accelerating, contentType: "image/png" });

  // The game runs in simulated time, so compare distances, not seconds: this holds on a slow
  // machine too. Poll fast, because the car covers 14 m/s at 50 km/h.
  await expect
    .poll(async () => (await car(page)).speed, { timeout: 60_000, intervals: [5] })
    .toBeGreaterThanOrEqual(KMH_50);
  const reached = await car(page);
  const distance = Math.hypot(reached.x - origin.x, reached.z - origin.z);
  // The browser runs the same fixed-step simulation as the unit tests. A loaded machine runs
  // up to 30 steps per frame and answers the poll late, so the car is read a little past
  // 50 km/h: compare the distance at the speed actually read, which is on the same curve.
  expect(Math.abs(distance - simulatedDistanceAt(reached.speed))).toBeLessThan(3);
  // Independent of the tune: 3 to 4 s to 50 km/h (see physics.test.ts) covers 18 to 28 m.
  const distanceTo50 =
    distance - (simulatedDistanceAt(reached.speed) - simulatedDistanceAt(KMH_50));
  expect(distanceTo50).toBeGreaterThan(18);
  expect(distanceTo50).toBeLessThan(28);

  // First gear reaches about 65 km/h, so the engine revs high at 50 km/h.
  expect(reached.rpm).toBeGreaterThan(4000);
  await page.keyboard.up("KeyW");
  expect(errors).toEqual([]);
});

test("S brakes from 50 km/h to a stop within the spec distance", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const errors = await openCar(page);
  const origin = await car(page);
  const travelled = (state: { x: number; z: number }) =>
    Math.hypot(state.x - origin.x, state.z - origin.z);

  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => (await car(page)).speed, { timeout: 60_000, intervals: [5] })
    .toBeGreaterThanOrEqual(KMH_50);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("KeyS");
  const braking = await car(page);
  expect(braking.speed).toBeGreaterThan(0.95 * KMH_50);
  expect(travelled(braking)).toBeLessThan(100);
  // Near the end of the stop the nose is down and the brake lights glow. A screenshot lags the
  // game by several frames in the headless renderer (one taken at 24 km/h still showed dull
  // lamps), so take it late in the stop, at a quarter of the start speed.
  // S held after the stop drives backwards, so keep the furthest point reached on the way.
  const ahead = (state: { x: number; z: number }) =>
    (state.x - braking.x) * Math.sin(braking.heading) +
    (state.z - braking.z) * Math.cos(braking.heading);
  let furthest = 0;
  const sample = async () => {
    const state = await car(page);
    furthest = Math.max(furthest, ahead(state));
    return state.speed;
  };
  // Wall-clock limits for a slow CI runner; the distance check below uses game time only.
  await expect.poll(sample, { timeout: 40_000, intervals: [5] }).toBeLessThan(0.25 * KMH_50);
  const shot = await page.screenshot({ path: testInfo.outputPath("car2_braking.png") });
  await testInfo.attach("braking", { body: shot, contentType: "image/png" });
  await expect.poll(sample, { timeout: 40_000, intervals: [5] }).toBeLessThan(0.3);
  const stopped = await car(page);
  await page.keyboard.up("KeyS");

  const distance = furthest;
  const expected = braking.speed ** 2 / (2 * redHatchback.brakeDecel);
  expect(distance).toBeGreaterThan(0.8 * expected);
  expect(distance).toBeLessThan(1.35 * expected);
  expect(stopped.heading).toBe(braking.heading);
  expect(errors).toEqual([]);
});

test("S from rest drives backwards, slowly, and W stops it", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openCar(page);
  const origin = await car(page);
  await page.keyboard.down("KeyS");
  await expect
    .poll(async () => (await car(page)).speed, { timeout: 30_000, intervals: [50] })
    .toBe(-redHatchback.reverseMaxSpeed);
  await page.keyboard.up("KeyS");
  const backwards = await car(page);
  const along =
    (backwards.x - origin.x) * Math.sin(origin.heading) +
    (backwards.z - origin.z) * Math.cos(origin.heading);
  expect(along).toBeLessThan(-1);
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => (await car(page)).speed, { timeout: 15_000, intervals: [30] })
    .toBeGreaterThan(0);
  await page.keyboard.up("KeyW");
  expect(errors).toEqual([]);
});

test("the chase view widens the live field of view with speed, and the walk view restores it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = await openCar(page);
  const view = async () => {
    const state = await page.evaluate(() => window.__game?.camera);
    if (!state) throw new Error("window.__game is not set");
    return state;
  };
  /** The particles keep their world size: the point scale follows the live projection. */
  const pointScaleOf = ({ height, fov }: { height: number; fov: number }) =>
    height / (2 * Math.tan((fov * Math.PI) / 360));
  expect((await view()).fov).toBeCloseTo(CHASE_BASE_FOV, 6);

  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => (await car(page)).speed, { timeout: 60_000, intervals: [5] })
    .toBeGreaterThanOrEqual(KMH_50);
  // At 50 km/h the target is 56.6°; the view eases towards it.
  await expect
    .poll(async () => (await view()).fov, { timeout: 10_000, intervals: [20] })
    .toBeGreaterThan(CHASE_BASE_FOV + 0.5);
  const wide = await view();
  expect(wide.fov).toBeLessThan(57);
  expect(wide.pointScale).toBeCloseTo(pointScaleOf(wide), 6);
  await page.keyboard.up("KeyW");

  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("walk");
  await expect
    .poll(async () => (await view()).fov, { timeout: 10_000, intervals: [20] })
    .toBeCloseTo(CHASE_BASE_FOV, 6);
  const walking = await view();
  expect(walking.pointScale).toBeCloseTo(pointScaleOf(walking), 6);
  expect(errors).toEqual([]);
});
