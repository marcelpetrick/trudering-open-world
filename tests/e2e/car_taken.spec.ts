// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: the player drives a police car of the street. The dial fits it, the horn key switches the
// siren, a crash and a repair work, and the menu keeps the vehicle that the player chose. One page load.
import { takenSpec } from "../../src/car/taken";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { draws, drawsOnDemand } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { teleport } from "./helpers/police";
import { pixelRatios } from "./helpers/scenePixels";
import { allLoaded, drawnNow } from "./helpers/simTime";
import { expect as expectNow, test, type Page } from "./helpers/test";

/** A loaded machine needs some seconds for a frame. */
const expect = expectNow.configure({ timeout: 60_000 });

/** A free run of 7 m up to a trunk, facing +z. */
const BEFORE_A_TREE = { x: -84.5, z: -101.9, heading: 0 };

async function load(page: Page, query = "") {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`./?teleport&mute=0&volume=0${query}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  return errors;
}

const now = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game) throw new Error("window.__game is not set");
    const { taken, siren, health, speed } = game.car;
    const level = game.audio.sirenLevel;
    return { mode: game.mode, taken, siren, health, speed, level };
  });

test("REQ-098 a taken police car has its dial, its siren, its damage and its repair", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await withoutPicture(page);
  const errors = await load(page);
  await page.evaluate((key) => localStorage.setItem(key, "buggy"), VEHICLE_STORAGE_KEY);
  await allLoaded(page);
  await drawnNow(page);
  const programs = () => page.evaluate(() => window.__game?.memory.programs);
  const compiled = await programs();

  await page.evaluate(() => window.__game?.takeCar?.("police"));
  await expect.poll(() => now(page)).toMatchObject({ mode: "car", taken: "police", siren: false });
  await drawnNow(page);
  // A new shader would stop the picture at the moment of the taking.
  expect(await programs()).toBe(compiled);
  const top = Math.round(takenSpec("police").maxSpeed * 3.6);
  const labels = await page.locator("#speedometer text").allTextContents();
  expect(Math.max(...labels.map(Number).filter(Number.isFinite))).toBeGreaterThan(top);

  // The horn key switches the siren on and off, and it ends when the player gets out.
  // A held key, with the repeats that it sends, counts once.
  for (let i = 0; i < 4; i++) await page.keyboard.down("KeyB");
  await expect.poll(() => now(page)).toMatchObject({ siren: true, level: 1 });
  await page.keyboard.up("KeyB");
  await drawnNow(page);
  expect((await now(page)).siren).toBe(true);
  await page.keyboard.press("KeyB");
  await expect.poll(() => now(page)).toMatchObject({ siren: false, level: 0 });
  await page.keyboard.press("KeyB");
  await expect.poll(() => now(page)).toMatchObject({ siren: true, level: 1 });
  await page.keyboard.press("KeyF");
  await expect.poll(() => now(page)).toMatchObject({ mode: "walk", siren: false, level: 0 });
  await page.keyboard.press("KeyF");
  await expect.poll(() => now(page)).toMatchObject({ mode: "car", taken: "police", siren: false });

  // The menu has no such car: nothing is chosen in it, and the choice of the player stays.
  await page.keyboard.press("KeyG");
  const menu = page.getByRole("dialog", { name: "Vehicles" });
  await expect(menu.getByRole("radio", { name: "Red car" })).toBeVisible();
  await expect(menu.locator('input[name="vehicle"]:checked')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  const saved = (key: string) => localStorage.getItem(key);
  expect(await page.evaluate(saved, VEHICLE_STORAGE_KEY)).toBe("buggy");

  // The worst case: a crash. It costs health, and R repairs the car.
  await teleport(page, BEFORE_A_TREE, 70);
  await expect.poll(async () => (await now(page)).health).toBeLessThan(100);
  expect((await now(page)).health).toBeGreaterThan(0);
  await expect.poll(async () => Math.abs((await now(page)).speed)).toBeLessThan(0.1);
  await page.keyboard.down("KeyR");
  await expect.poll(async () => (await now(page)).health).toBe(100);
  await page.keyboard.up("KeyR");
  expect((await now(page)).taken).toBe("police");

  // The menu brings a car of the player back.
  await page.keyboard.press("KeyG");
  await menu.getByRole("radio", { name: "Red car" }).click();
  await expect.poll(() => now(page)).toMatchObject({ taken: undefined, siren: undefined });
  expect(errors).toEqual([]);
});

test("REQ-075, REQ-098 at night a taken car drives with its lamps on, and no shader is built for it", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await withoutPicture(page);
  const errors = await load(page, "&time=night");
  await allLoaded(page);
  await drawnNow(page);
  const programs = () => page.evaluate(() => window.__game?.memory.programs);
  const compiled = await programs();
  for (const type of [6, "police"] as const) {
    await page.evaluate((type) => window.__game?.takeCar?.(type), type);
    await expect.poll(() => now(page)).toMatchObject({ mode: "car", taken: type });
    if (type === "police") await page.keyboard.press("KeyB");
    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await now(page)).speed).toBeGreaterThan(2);
    await page.keyboard.up("KeyW");
    await drawnNow(page);
    expect(await programs(), `type ${type}`).toBe(compiled);
  }
  expect((await now(page)).siren).toBe(true);
  expect(errors).toEqual([]);
});

test.describe("at the paint shop", () => {
  // A small window: the software renderer of the test draws it faster.
  test.use({ viewport: { width: 640, height: 360 } });

  test("REQ-098, REQ-050 the paint shop paints the taken car, also after a repair", async ({
    page,
  }, info) => {
    test.setTimeout(300_000);
    await drawsOnDemand(page);
    const errors = await load(page);
    await allLoaded(page);
    // A silver estate with some damage, taken at the car repair shop: a car that is put somewhere is whole.
    await teleport(page, { x: -29.39, z: -732.28, heading: 1.6 });
    await page.evaluate(() => window.__game?.takeCar?.(2, { colour: 0xb4b9be, health: 60 }));
    await expect.poll(() => now(page)).toMatchObject({ mode: "car", taken: 2, health: 60 });
    await expect(page.locator("#mission")).toHaveText("Press C to paint the car");
    /** The share of violet pixels where the car stands in the picture. */
    const violet = async (name: string) => {
      await draws(page, true);
      await drawnNow(page);
      await drawnNow(page);
      const png = await page.screenshot({ path: info.outputPath(`${name}.png`), timeout: 60_000 });
      await draws(page, false);
      const car = { left: 240, top: 150, width: 160, height: 110 };
      return (await pixelRatios(page, png, [{ ...car, colour: "violet" }]))[0] ?? NaN;
    };
    const before = await violet("silver");
    await page.keyboard.press("KeyC");
    const dialog = page.getByRole("dialog", { name: "Paint the car" });
    await dialog.getByText("Violet").click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    const painted = await violet("violet");
    expect((await now(page)).health).toBe(60);
    await page.keyboard.down("KeyR");
    await expect.poll(async () => (await now(page)).health).toBe(100);
    await page.keyboard.up("KeyR");
    const repaired = await violet("repaired");
    expect(before).toBeLessThan(0.01);
    expect(painted).toBeGreaterThan(0.2);
    // A repair gives it a new body, which keeps the new paint.
    expect(repaired).toBeGreaterThan(0.2);
    expect((await now(page)).taken).toBe(2);
    expect(errors).toEqual([]);
  });
});
