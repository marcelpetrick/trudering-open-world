// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: the school bus is there at the start when it was chosen before, turns, brakes with a hiss,
// opens its door on the right, tears a hedge, and loads when the menu asks for it. Two page loads.
import { expect, test, type Page } from "./helpers/test";
import { bus } from "../../src/car/busSpec";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { drawnNow, drawnSince, holdFor, ticks } from "./helpers/simTime";

/** The middle of a hedge is 12 m ahead of here, and the way is free before and behind it. */
const HEDGE = { x: -29.961, z: -59.046, heading: 2.2273 };
const BUS_CODE = "**/assets/busRide-*.js";
const YELLOW = 0xf2c014;

const ready = (page: Page) =>
  page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
const menuOf = (page: Page) => page.getByRole("dialog", { name: "Vehicles" });
const radio = (page: Page, name: string) => menuOf(page).getByRole("radio", { name });

const game = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    const { rides, lastRide } = view.audio;
    return {
      ...{ mode: view.mode, player: { ...view.player }, car: { ...view.car }, rides, lastRide },
      broken: view.broken.things.map(({ kind }) => kind),
      render: { ...view.render },
    };
  });
const placeCar = (page: Page, x: number, z: number, heading: number, speed: number) =>
  page.evaluate(
    (pose) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "car", ...pose: readonly number[]) => void;
      };
      __teleport("car", ...pose);
    },
    [x, z, heading, speed] as const,
  );
/** Where the player is, seen from the vehicle: metres to its left and ahead. */
const beside = ({ player, car }: Awaited<ReturnType<typeof game>>) => {
  const [x, z] = [player.x - car.x, player.z - car.z];
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  return { left: x * cos - z * sin, ahead: x * sin + z * cos };
};

test.use({ viewport: { width: 800, height: 500 } });

test("REQ-090 the school bus: there at the start, get in, drive, brake, get out, and choose it", async ({
  page,
  missing,
}, info) => {
  test.setTimeout(300_000);
  await page.addInitScript(
    ([key, id]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, id);
    },
    [VEHICLE_STORAGE_KEY, "bus"] as const,
  );
  await page.goto("./?teleport");
  await ready(page);
  const before = await game(page);
  expect(before.car).toMatchObject({ vehicle: "bus", colour: YELLOW, health: 100 });

  // The door hisses for the driver.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await expect(page.locator("#mode")).toHaveText("Bus · 0 km/h");
  await expect.poll(async () => (await game(page)).rides).toBeGreaterThan(before.rides);
  expect((await game(page)).lastRide).toBe("doors");

  // Along the street, round a bend, and a stop with the hiss of the air brake.
  await holdFor(page, "KeyW", 4);
  const rolling = await game(page);
  expect(rolling.car.speed * 3.6).toBeGreaterThan(15);
  await page.keyboard.down("KeyA");
  await holdFor(page, "KeyW", 1.5);
  await drawnNow(page);
  await page.screenshot({ path: info.outputPath("bend.png"), timeout: 60_000 });
  await page.keyboard.up("KeyA");
  const bent = await game(page);
  expect(bent.car.heading - rolling.car.heading).toBeGreaterThan(0.2);
  expect(bent.render.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(bent.render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  await page.keyboard.down("Space");
  await expect.poll(async () => (await game(page)).lastRide, { timeout: 60_000 }).toBe("airBrake");
  await page.keyboard.up("Space");

  // The driver gets out on the right at the front door, and it opens for them.
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("walk");
  const out = beside(await game(page));
  // The view of the game rounds each place to 0.1 m.
  expect(Math.abs(out.left + bus.width / 2 + 0.55)).toBeLessThan(0.15);
  expect(Math.abs(out.ahead - bus.exit.along)).toBeLessThan(0.15);
  await expect.poll(async () => (await game(page)).lastRide).toBe("doors");
  await drawnSince(page, (await ticks(page)) + 45);
  await page.screenshot({ path: info.outputPath("out.png"), timeout: 60_000 });
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");

  // Through a hedge at 30 km/h without a stop.
  await page.keyboard.down("KeyW");
  await placeCar(page, HEDGE.x, HEDGE.z, HEDGE.heading, 30 / 3.6);
  await expect
    .poll(async () => (await game(page)).broken.includes("hedge"), { timeout: 60_000 })
    .toBe(true);
  await page.keyboard.up("KeyW");
  expect((await game(page)).car.speed).toBeGreaterThan(5);

  // Its code does not come: the menu says so, and the next choice loads it again (REQ-080).
  missing.push("The school bus does not load");
  await page.route(BUS_CODE, (route) => route.abort());
  await page.evaluate((key) => localStorage.setItem(key, "hatchback"), VEHICLE_STORAGE_KEY);
  await page.reload();
  await ready(page);
  expect((await game(page)).car.vehicle).toBe("hatchback");
  await page.keyboard.press("KeyG");
  await radio(page, "School bus").click();
  await expect(menuOf(page).getByRole("status")).toHaveText(/^The school bus did not load\./);
  await expect(radio(page, "Red car")).toBeChecked();
  await page.unroute(BUS_CODE);
  await radio(page, "School bus").click();
  await expect(radio(page, "School bus")).toBeChecked();
  await expect(menuOf(page).getByRole("status")).toHaveText("");
  await expect(menuOf(page).getByRole("radio", { name: "Yellow" })).toBeChecked();
  await page.screenshot({ path: info.outputPath("menu.png"), timeout: 60_000 });
  expect((await game(page)).car).toMatchObject({ vehicle: "bus", colour: YELLOW, health: 100 });
  expect(await page.evaluate((key) => localStorage.getItem(key), VEHICLE_STORAGE_KEY)).toBe("bus");
});
