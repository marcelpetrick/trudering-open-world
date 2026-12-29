// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-105: the tank garage. The player walks to its door, presses E, waits until the tank has rolled
// out, and drives it with F. Two presses give one tank, and who stands in its way stops it.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { withoutPicture } from "./helpers/layout";
import { allLoaded, drawnNow, drawnSince, ticks } from "./helpers/simTime";
import { GARAGE, HOUSE, placeAt, seenFromHouse, TANK_OUT } from "../../src/city/garage/site";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 90_000 });
const FRONT = HOUSE.length / 2;
/** Somebody there looks at the door. */
const TO_THE_DOOR = GARAGE.heading + Math.PI;

const now = (page: Page) =>
  page.evaluate(() => {
    const { mode, car, player, take, garage, render } = window.__game ?? {};
    if (!mode || !car || !player || !take || !garage || !render)
      throw new Error("window.__game is not set");
    return {
      ...{ mode, take, garage, render: { ...render }, player: { x: player.x, z: player.z } },
      car: { x: car.x, z: car.z, vehicle: car.vehicle, speed: car.speed },
    };
  });
const put = (page: Page, along: number, across: number, heading = TO_THE_DOOR) =>
  page.evaluate(
    ({ x, z, heading: turn }) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "walker" | "car", x: number, z: number, heading: number) => void;
      };
      __teleport("walker", x, z, turn);
    },
    { ...placeAt(along, across), heading },
  );
async function start(page: Page) {
  await page.goto("./?teleport");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  await allLoaded(page);
}

test("REQ-105 E opens the garage, the tank rolls out, and F drives it", async ({ page }, info) => {
  test.setTimeout(400_000);
  const picture = async (name: string) => {
    await drawnNow(page);
    await page.screenshot({ path: info.outputPath(`${name}.png`), timeout: 60_000 });
  };
  const hint = page.locator("#door-hint");
  await start(page);
  await put(page, FRONT + 14, 3);
  await expect.poll(async () => (await now(page)).garage.built).toBe(true);
  await drawnSince(page, (await ticks(page)) + 30);
  await picture("1-closed");
  expect((await now(page)).garage).toMatchObject({ ready: true, phase: "shut", lift: 0 });
  const closed = await now(page);
  expect(closed.render.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(closed.render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  await expect(hint).toBeHidden();

  // On foot to the door: the page says what E does there.
  await page.keyboard.down("KeyW");
  await expect(hint).toHaveText("Press E to open the tank garage");
  await page.keyboard.up("KeyW");
  const at = seenFromHouse((await now(page)).player);
  expect(at.along).toBeLessThan(FRONT + 5.1);
  await picture("2-prompt");

  // Two presses, one tank.
  await page.keyboard.press("KeyE");
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await now(page)).garage.phase).not.toBe("shut");
  await expect(hint).toBeHidden();
  // In the way of the tank: it waits, and the page asks the player to step aside.
  await put(page, FRONT + 4, 0);
  await expect.poll(async () => (await now(page)).garage.waits).toBe(true);
  await expect(hint).toHaveText("Clear the way: the tank comes out");
  await picture("3-waits");
  expect((await now(page)).garage.phase).toBe("rolling");
  await put(page, FRONT + 9, -6.5, GARAGE.heading + Math.PI / 2 + 0.5);
  await expect
    .poll(async () => (await now(page)).garage.along, { intervals: [50] })
    .toBeGreaterThan(4);
  await picture("4-rolls");
  await expect.poll(async () => (await now(page)).garage.phase).toBe("out");
  await expect(hint).toBeHidden();
  await picture("5-out");
  const out = await now(page);
  expect(out.take.left).toHaveLength(1);
  expect(out.take.left[0]).toMatchObject({ vehicle: "tank", health: 100 });

  // F at the tank: the own car stays where it was.
  await put(page, TANK_OUT, 3);
  await expect.poll(async () => (await now(page)).take.offers).toBe("left");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).car.vehicle).toBe("tank");
  expect((await now(page)).take.left.map(({ vehicle }) => vehicle)).toEqual(["hatchback"]);
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => seenFromHouse((await now(page)).car).along, { intervals: [50] })
    .toBeGreaterThan(TANK_OUT + 6);
  await page.keyboard.up("KeyW");
  await picture("6-drives");
  // The garage stays open and gives no second tank.
  expect((await now(page)).garage).toMatchObject({ phase: "out", lift: 1 });
});

test("REQ-105 the walls stop who walks, and the big map shows the garage", async ({ page }) => {
  test.setTimeout(300_000);
  await withoutPicture(page);
  await start(page);
  await put(page, 0, 6, GARAGE.heading - Math.PI / 2);
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => seenFromHouse((await now(page)).player).across, { intervals: [50] })
    .toBeLessThan(3.6);
  const from = await ticks(page);
  await expect.poll(async () => (await ticks(page)) - from).toBeGreaterThan(60);
  await page.keyboard.up("KeyW");
  expect(seenFromHouse((await now(page)).player).across).toBeGreaterThan(HOUSE.width / 2);

  await page.keyboard.press("KeyM");
  await expect(page.getByRole("dialog", { name: "Map" })).toContainText("tank garage");
});

test.describe("on a touch screen", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test("REQ-105 the door button is that of the garage, and a tap opens it", async ({ page }) => {
    test.setTimeout(300_000);
    await start(page);
    await put(page, FRONT + 3, 3);
    const button = page.getByRole("button", { name: "Open the tank garage" });
    await expect(button).toBeVisible();
    await expect(button).toHaveText("Garage");
    await expect(page.locator("#door-hint")).toHaveText("Tap Garage to open the tank garage");
    await button.tap();
    await expect.poll(async () => (await now(page)).garage.phase).not.toBe("shut");
    await expect(button).toBeHidden();
  });
});
