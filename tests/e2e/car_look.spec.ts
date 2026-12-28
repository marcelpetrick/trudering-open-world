// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061, REQ-093, REQ-095: the player looks around from a vehicle with a drag of the mouse or of a
// finger and with Q, and the view swings back on the way. It also leaves the tree over a tank.
import { expect, test, type Page } from "./helpers/test";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import type { VehicleId } from "../../src/car/spec";
import { drive, load, startChase, teleport } from "./helpers/police";
import { drawnNow, ticks, ticksPassed } from "./helpers/simTime";

/** A tank that pushes this house stands under a tree: its leaves filled the picture. */
const UNDER_A_TREE = { x: -99, z: -76.6, heading: -2.48 };

const choose = (page: Page, id: VehicleId) =>
  page.addInitScript(([key, id]) => localStorage.setItem(key, id), [
    VEHICLE_STORAGE_KEY,
    id,
  ] as const);

/** The turn of the view round the vehicle (degrees): 0 is behind it, 90 on its right side. */
const view = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game) throw new Error("window.__game is not set");
    const { car, camera } = game;
    const { eye } = camera;
    const angle = Math.atan2(car.x - eye.x, car.z - eye.z) - car.heading;
    return {
      turn: (Math.atan2(Math.sin(angle), Math.cos(angle)) * 180) / Math.PI,
      away: Math.hypot(eye.x - car.x, eye.z - car.z),
      height: eye.y,
      speed: car.speed,
    };
  });
const turnOf = async (page: Page) => Math.abs((await view(page)).turn);
const seconds = async (page: Page, count: number) =>
  ticksPassed(page, await ticks(page), Math.round(count * 60));
const picture = async (page: Page, name: string) => {
  await drawnNow(page);
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), timeout: 60_000 });
};
/** From rest to rolling, so that the view may swing back. */
const rolls = (page: Page) =>
  expect.poll(async () => (await view(page)).speed, { timeout: 60_000 }).toBeGreaterThan(2.5);

test("REQ-093 a drag shows the bicycle from the side on the way, the view swings back, and Q looks back", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await choose(page, "bicycle");
  const errors = await load(page);
  await drive(page);
  await seconds(page, 0.5);
  expect(await turnOf(page)).toBeLessThan(2);

  // At a standstill the view stays where the drag has left it.
  const drag = async (by: number) => {
    await page.mouse.move(700, 300);
    await page.mouse.down();
    await page.mouse.move(700 + by, 300, { steps: 5 });
  };
  await drag(-200);
  await page.mouse.up();
  await seconds(page, 4);
  expect((await view(page)).turn).toBeCloseTo((200 * 0.005 * 180) / Math.PI, 0);
  await drag(200);
  await page.mouse.up();

  await page.keyboard.down("KeyW");
  await rolls(page);
  await drag(-314);
  // While the button is down it stays, longer than the 2 s after a drag.
  await seconds(page, 3);
  const side = await view(page);
  expect(Math.abs(side.turn - 90)).toBeLessThan(12);
  expect(side.speed).toBeGreaterThan(2.5);
  await picture(page, "side");
  await page.mouse.up();
  await seconds(page, 1);
  expect(Math.abs((await view(page)).turn - 90)).toBeLessThan(12);
  await expect.poll(() => turnOf(page), { timeout: 60_000 }).toBeLessThan(8);

  await page.keyboard.down("KeyQ");
  await expect.poll(() => turnOf(page), { timeout: 60_000 }).toBeGreaterThan(165);
  await picture(page, "back");
  await page.keyboard.up("KeyQ");
  await expect.poll(() => turnOf(page), { timeout: 60_000 }).toBeLessThan(8);
  await page.keyboard.up("KeyW");

  // With reduced motion the next picture looks back, without a swing.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.keyboard.down("KeyQ");
  await drawnNow(page);
  expect(await turnOf(page)).toBeGreaterThan(165);
  await page.keyboard.up("KeyQ");
  expect(errors).toEqual([]);
});

test("REQ-095 the view leaves the tree while an officer runs to the tank", async ({ page }) => {
  test.setTimeout(400_000);
  await choose(page, "tank");
  const errors = await load(page);
  await drive(page);
  await teleport(page, UNDER_A_TREE);
  await page.keyboard.down("KeyW");
  await seconds(page, 8);
  expect(await turnOf(page)).toBeLessThan(8);
  await startChase(page);
  // The run is short: the turn counts only in a frame of the run, before the camera of the arrest.
  await page.waitForFunction(
    () => {
      const game = window.__game;
      if (game?.police?.tank !== "run" || game.police.phase !== "chasing") return false;
      const { car, camera } = game;
      const angle = Math.atan2(car.x - camera.eye.x, car.z - camera.eye.z) - car.heading;
      return Math.cos(angle) < Math.cos(Math.PI / 12);
    },
    null,
    { timeout: 240_000 },
  );
  await page.keyboard.up("KeyW");
  expect(errors).toEqual([]);
});

test.describe("a phone", () => {
  test.use({
    viewport: { width: 740, height: 360 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });

  test("REQ-061 a finger on the free right side looks around; the stick and the buttons do not", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const errors = await load(page);
    await page.getByRole("button", { name: "Get in the car" }).tap();
    await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
    await seconds(page, 0.5);
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: string,
      ...touchPoints: readonly { x: number; y: number; id?: number }[]
    ) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [...touchPoints] } as never);
    const swipe = async (from: { x: number; y: number }) => {
      await touch("touchStart", from);
      await touch("touchMove", { x: from.x + 50, y: from.y });
      await touch("touchMove", { x: from.x + 100, y: from.y });
      await touch("touchEnd");
      await seconds(page, 0.5);
      return (await view(page)).turn;
    };
    const honk = await page.getByRole("button", { name: "Horn" }).boundingBox();
    if (!honk) throw new Error("no horn");
    expect(Math.abs(await swipe({ x: honk.x + 10, y: honk.y + 10 }))).toBeLessThan(2);
    expect(Math.abs(await swipe({ x: 80, y: 250 }))).toBeLessThan(2);
    const free = { x: 740 * 0.5, y: 120 };
    expect(await swipe(free)).toBeCloseTo((-100 * 0.005 * 180) / Math.PI, 0);
    await picture(page, "touch");
    // On the way it swings back once the finger is up.
    const pedal = await page.getByRole("button", { name: "Gas pedal" }).boundingBox();
    if (!pedal) throw new Error("no gas pedal");
    const gas = { x: pedal.x + pedal.width / 2, y: pedal.y + pedal.height / 2, id: 1 };
    await touch("touchStart", gas);
    await expect.poll(() => turnOf(page), { timeout: 60_000 }).toBeLessThan(5);
    // A second finger looks around while the first one stays on the gas, also when it goes up.
    const slow = (await view(page)).speed;
    await touch("touchStart", gas, { ...free, id: 2 });
    await touch("touchMove", gas, { x: free.x + 100, y: free.y, id: 2 });
    await seconds(page, 0.5);
    const both = await view(page);
    expect(both.turn).toBeLessThan(-20);
    expect(both.speed).toBeGreaterThan(slow);
    // The browser wants the finger that goes up, not the one that stays.
    await touch("touchEnd", { x: free.x + 100, y: free.y, id: 2 });
    await expect.poll(() => turnOf(page), { timeout: 60_000 }).toBeLessThan(5);
    expect((await view(page)).speed).toBeGreaterThan(both.speed);
    await touch("touchEnd");
    expect(errors).toEqual([]);
  });
});
