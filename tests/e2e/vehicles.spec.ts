// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-056: the vehicle menu by keyboard and touch, the choice after a reload, and one
// drive with each vehicle.
import { expect, test, type Page } from "@playwright/test";
import { stepCar } from "../../src/car/physics";
import { buggy, redHatchback, tank, type VehicleId, type VehicleSpec } from "../../src/car/spec";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { CAR_COLOURS } from "../../src/missions/paint";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { coveredControls } from "./helpers/layout";
import { holdFor } from "./helpers/simTime";

/** A tree beside Turnerstraße with free ground before it. */
const TREE = { x: -84.5, z: -97.28 };
const KMH = 1 / 3.6;

function colour(name: string) {
  const found = CAR_COLOURS.find((one) => one.name === name);
  if (!found) throw new Error(`no colour ${name}`);
  return found;
}
const yellow = colour("Yellow");
const blue = colour("Blue");

async function load(page: Page, stored?: VehicleId) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.addInitScript(
    ([key, id]) => {
      if (id) localStorage.setItem(key, id);
    },
    [VEHICLE_STORAGE_KEY, stored] as const,
  );
  await page.goto("./?teleport");
  await ready(page);
  return errors;
}

const ready = (page: Page) =>
  page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });

const menuOf = (page: Page) => page.getByRole("dialog", { name: "Vehicles" });
const radio = (page: Page, name: string, exact = false) =>
  menuOf(page).getByRole("radio", { name, exact });

const game = (page: Page) =>
  page.evaluate(() => {
    const view = window.__game;
    if (!view) throw new Error("window.__game is not set");
    return { mode: view.mode, player: { ...view.player }, car: { ...view.car } };
  });

/** The kinds of the things broken so far (REQ-059). */
const broken = (page: Page) =>
  page.evaluate(() => window.__game?.broken.things.map(({ kind }) => kind) ?? []);

const placeCar = (page: Page, x: number, z: number, heading: number, speed: number) =>
  page.evaluate(
    (pose) => {
      const { __teleport: teleport } = window as unknown as {
        __teleport: (who: "car", ...pose: readonly number[]) => void;
      };
      teleport("car", ...pose);
    },
    [x, z, heading, speed] as const,
  );

/** Gets in, and checks that the HUD names the vehicle. */
async function getIn(page: Page, name: string) {
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await game(page)).mode).toBe("car");
  await expect(page.locator("#mode")).toHaveText(`${name} · 0 km/h`);
}

test("REQ-058 G opens the menu; vehicle and colour change by keyboard and stay after a reload", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  const start = await game(page);
  expect(start.car.vehicle).toBe("hatchback");
  const sources = page.getByRole("button", { name: "Sources", exact: true });
  await page.keyboard.press("Tab");
  await expect(sources).toBeFocused();
  // Only one overlay is open: G in the help switches to the menu, and H does nothing there.
  const help = page.getByRole("dialog", { name: "Help" });
  await page.keyboard.press("KeyH");
  await expect(help).toBeVisible();
  await page.keyboard.press("KeyG");
  await expect(help).toBeHidden();
  await expect(menuOf(page)).toBeVisible();
  await page.keyboard.press("KeyH");
  await expect(help).toBeHidden();
  await expect(radio(page, "Red car")).toBeChecked();
  await expect(radio(page, "Red car")).toHaveAccessibleDescription(/on the street/);
  await expect(menuOf(page).getByText("110 km/h", { exact: true })).toBeVisible();
  await expect(menuOf(page).getByText("60 km/h", { exact: true })).toBeVisible();
  // Three vehicles and at least eight colours.
  expect(await menuOf(page).getByRole("radio").count()).toBeGreaterThanOrEqual(11);

  await page.keyboard.press("Tab");
  await expect(radio(page, "Red car")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(radio(page, "Buggy")).toBeChecked();
  expect((await game(page)).car.vehicle).toBe("buggy");
  await page.keyboard.press("ArrowDown");
  await expect(radio(page, "Tank")).toBeChecked();
  const swapped = await game(page);
  // The tank stands where the car stood; the player stepped out of its way.
  expect(swapped.car).toMatchObject({ vehicle: "tank", x: start.car.x, z: start.car.z });
  expect(swapped.player).not.toEqual(start.player);

  await page.keyboard.press("Tab");
  await expect(radio(page, "Red", true)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  expect((await game(page)).car.colour).toBe(yellow.hex);
  await page.keyboard.press("KeyG");
  await expect(menuOf(page)).toBeHidden();
  await expect(sources).toBeFocused();

  await page.reload();
  await ready(page);
  const again = await game(page);
  expect(again.car).toMatchObject({ vehicle: "tank", colour: yellow.hex });
  // The player does not start inside the long tank.
  await holdFor(page, "KeyS", 1);
  expect((await game(page)).player).not.toEqual(again.player);
  await page.keyboard.press("KeyG");
  await expect(radio(page, "Tank")).toBeChecked();
  await expect(radio(page, yellow.name)).toBeChecked();
  expect(errors).toEqual([]);
});

test("REQ-058 a rolling vehicle is not changed, and the menu says why", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  await getIn(page, "Car");
  const { car } = await game(page);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await game(page)).car.speed).toBeGreaterThan(20 * KMH);
  await page.keyboard.press("KeyG");
  await radio(page, "Buggy").click();
  await expect(menuOf(page).getByRole("status")).toHaveText("Stop first, then choose again.");
  await expect(radio(page, "Red car")).toBeChecked();
  await page.keyboard.up("KeyW");
  expect((await game(page)).car.vehicle).toBe("hatchback");

  await placeCar(page, car.x, car.z, car.heading, 0);
  await radio(page, "Buggy").click();
  await expect(radio(page, "Buggy")).toBeChecked();
  await expect(menuOf(page).getByRole("status")).toHaveText("");
  await page.keyboard.press("Escape");
  // The player keeps the wheel.
  await expect(page.locator("#mode")).toHaveText(/^Buggy · \d+ km\/h$/);
  expect(errors).toEqual([]);
});

/** Metres from rest to `speed` (m/s) in the 60 Hz simulation, between the two steps around it. */
function simulatedDistance(spec: VehicleSpec, speed: number): number {
  let state = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
  let previous = state;
  while (state.speed < speed) {
    previous = state;
    state = stepCar(state, { throttle: 1, steer: 0, brake: false, handbrake: false }, spec);
  }
  const share = (speed - previous.speed) / (state.speed - previous.speed);
  return previous.z + share * (state.z - previous.z);
}

test.describe("a drive", () => {
  // A small window: the software renderer of the test draws it faster.
  test.use({ viewport: { width: 640, height: 400 } });

  for (const [spec, name] of [
    [redHatchback, "Car"],
    [buggy, "Buggy"],
    [tank, "Tank"],
  ] as const) {
    test(`REQ-058 the stored ${spec.name.toLowerCase()} drives with its own power`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(240_000);
      const errors = await load(page, spec.id);
      await getIn(page, name);
      const start = (await game(page)).car;
      expect(start.vehicle).toBe(spec.id);
      await page.keyboard.down("KeyW");
      await expect
        .poll(async () => (await game(page)).car.speed, { timeout: 60_000, intervals: [5] })
        .toBeGreaterThan(25 * KMH);
      const { car } = await game(page);
      await expect(page.locator("#mode")).toHaveText(new RegExp(`^${name} · [1-9]\\d* km/h$`));
      await page.screenshot({ path: testInfo.outputPath(`${spec.id}.png`), timeout: 60_000 });
      await page.keyboard.up("KeyW");
      const render = await page.evaluate(() => {
        const { calls, triangles } = window.__game?.render ?? { calls: NaN, triangles: NaN };
        return { calls, triangles };
      });
      console.log(
        `REQ-058 ${spec.name}: ${render.calls} draw calls, ${render.triangles} triangles`,
      );
      expect(render.calls).toBeLessThanOrEqual(MAX_CALLS);
      expect(render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
      // Compare metres at the speed read, not seconds: this holds on a slow machine too.
      const metres = Math.hypot(car.x - start.x, car.z - start.z);
      expect(Math.abs(metres - simulatedDistance(spec, car.speed))).toBeLessThan(3);
      expect(errors).toEqual([]);
    });
  }

  test("REQ-058 the tank rolls through a tree without harm and turns on the spot", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const errors = await load(page, "tank");
    await getIn(page, "Tank");
    await page.keyboard.down("KeyW");
    await placeCar(page, TREE.x, TREE.z - 10, 0, 8);
    await expect
      .poll(async () => (await broken(page)).some((kind) => /^(small|big)Tree$/.test(kind)), {
        timeout: 60_000,
        intervals: [5],
      })
      .toBe(true);
    const { car } = await game(page);
    expect(car.speed).toBeGreaterThan(6);
    expect(car.health).toBe(100);
    // The posts on the way fall at once; a slow car would only bend them.
    const posts = await page.evaluate(() => window.__game?.posts.knocked.map(({ stage }) => stage));
    expect(posts?.length).toBeGreaterThan(0);
    expect(new Set(posts)).toEqual(new Set(["broken"]));
    await page.keyboard.up("KeyW");

    await page.keyboard.down("Space");
    await expect.poll(async () => (await game(page)).car.speed, { timeout: 60_000 }).toBe(0);
    await page.keyboard.up("Space");
    const before = (await game(page)).car;
    await holdFor(page, "KeyA", 2);
    const after = (await game(page)).car;
    expect(after.heading - before.heading).toBeGreaterThan(0.5);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.05);
    expect(errors).toEqual([]);
  });
});

for (const [name, viewport] of [
  ["upright", { width: 360, height: 553 }],
  ["sideways", { width: 640, height: 320 }],
] as const) {
  test.describe(`a phone held ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    test("REQ-058 Vehicles in the touch settings opens the menu, and a tap changes the vehicle", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      const errors = await load(page);
      const gear = page.locator(".touch-settings summary");
      await expect(gear).toBeVisible();
      await expect.poll(async () => (await coveredControls(page)).pairs).toEqual([]);
      await gear.tap();
      const button = page.locator("[data-vehicles]");
      await button.scrollIntoViewIfNeeded();
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(48);
      await page.screenshot({ path: test.info().outputPath(`settings-${name}.png`) });
      await button.tap();
      await expect(menuOf(page)).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`vehicles-${name}.png`) });
      const box = await menuOf(page).boundingBox();
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(viewport.width);
      expect((box?.y ?? 0) + (box?.height ?? 999)).toBeLessThanOrEqual(viewport.height);
      for (const label of await menuOf(page).locator("label").all()) {
        expect((await label.boundingBox())?.height).toBeGreaterThanOrEqual(48);
      }
      await menuOf(page).getByText("Buggy", { exact: true }).tap();
      await expect(radio(page, "Buggy")).toBeChecked();
      // The last colours are reached by scrolling inside the menu.
      await menuOf(page).getByText(blue.name, { exact: true }).tap();
      expect((await game(page)).car).toMatchObject({ vehicle: "buggy", colour: blue.hex });
      await menuOf(page).getByRole("button", { name: "Close" }).tap();
      await expect(menuOf(page)).toBeHidden();
      await expect(button).toBeFocused();
      expect(errors).toEqual([]);
    });
  });
}
