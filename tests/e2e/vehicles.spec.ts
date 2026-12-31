// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-056: the vehicle menu by keyboard and touch, the choice after a reload, and one
// drive with each vehicle.
import { expect, test, type Page } from "./helpers/test";
import { stepCar } from "../../src/car/physics";
import { DECAL_STORAGE_KEY } from "../../src/car/decalChoice";
import { buggy, redHatchback, tank, type VehicleId, type VehicleSpec } from "../../src/car/spec";
import { createCollider, parseCollision } from "../../src/game/collision";
import { VEHICLE_STORAGE_KEY } from "../../src/game/vehicleChoice";
import { CAR_COLOURS } from "../../src/missions/paint";
import { loadRealWorld } from "../unit/realWorld";
import { worldFile } from "../unit/worldFile";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { coveredControls, withoutPicture } from "./helpers/layout";
import { drawnSince, holdFor, ticks, ticksPassed, allLoaded } from "./helpers/simTime";

/** A tree beside Turnerstraße with free ground before it. */
const TREE = { x: -84.5, z: -97.28 };
/** Beside the hedge of a garden: the red car is free here, the wider tank stands on the hedge. */
const HEDGE = { x: -284.946, z: 72.092, heading: -2.4667 };
const KMH = 1 / 3.6;

function colour(name: string) {
  const found = CAR_COLOURS.find(({ id }) => id === name.toLowerCase());
  if (!found) throw new Error(`no colour ${name}`);
  return { ...found, name };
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

const place = (page: Page, who: "car" | "walker", ...pose: readonly number[]) =>
  page.evaluate(
    ([who, pose]) => {
      const { __teleport: teleport } = window as unknown as {
        __teleport: (who: "car" | "walker", ...pose: readonly number[]) => void;
      };
      teleport(who, ...pose);
    },
    [who, pose] as const,
  );
const placeCar = (page: Page, x: number, z: number, heading: number, speed: number) =>
  place(page, "car", x, z, heading, speed);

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

test("REQ-083 each vehicle keeps its own decal, chosen by key or mouse, also after a reload", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  const programs = () => page.evaluate(() => window.__game?.shaderPrograms);
  expect((await game(page)).car.decal).toBe("none");
  await page.keyboard.press("KeyG");
  const decals = menuOf(page).getByRole("group", { name: "Decal" });
  await expect(decals.getByRole("radio", { name: "None" })).toBeChecked();
  await allLoaded(page);
  const before = await programs();

  // CR-11: blue paint brings the red car its white stripes, and another colour takes them away.
  await radio(page, blue.name).focus();
  await page.keyboard.press("Space");
  await expect(decals.getByRole("radio", { name: "Stripes" })).toBeChecked();
  expect((await game(page)).car).toMatchObject({ colour: blue.hex, decal: "stripes" });
  await radio(page, yellow.name).click();
  await expect(decals.getByRole("radio", { name: "None" })).toBeChecked();
  expect((await game(page)).car).toMatchObject({ colour: yellow.hex, decal: "none" });
  await radio(page, blue.name).click();
  // By keyboard: they can be taken off and put on again.
  await decals.getByRole("radio", { name: "Stripes" }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(decals.getByRole("radio", { name: "None" })).toBeChecked();
  expect((await game(page)).car.decal).toBe("none");
  await page.keyboard.press("ArrowDown");
  await expect(decals.getByRole("radio", { name: "Stripes" })).toBeChecked();
  await drawnSince(page, (await ticks(page)) + 1);
  // No shader is compiled for it.
  expect(await programs()).toBe(before);

  // By mouse: the tank starts without a decal and gets hearts.
  await radio(page, "Tank").click();
  await expect(decals.getByRole("radio", { name: "None" })).toBeChecked();
  await decals.getByText("Hearts").click();
  expect((await game(page)).car).toMatchObject({ vehicle: "tank", decal: "hearts" });
  await radio(page, "Red car").click();
  await expect(decals.getByRole("radio", { name: "Stripes" })).toBeChecked();
  expect((await game(page)).car).toMatchObject({ vehicle: "hatchback", decal: "stripes" });

  await page.reload();
  await ready(page);
  expect((await game(page)).car).toMatchObject({ colour: blue.hex, decal: "stripes" });
  await page.keyboard.press("KeyG");
  await expect(decals.getByRole("radio", { name: "Stripes" })).toBeChecked();
  await radio(page, "Tank").click();
  expect((await game(page)).car.decal).toBe("hearts");

  // A broken stored value gives none.
  await page.evaluate((key) => localStorage.setItem(key, "💥"), `${DECAL_STORAGE_KEY}.tank`);
  await page.reload();
  await ready(page);
  expect((await game(page)).car).toMatchObject({ vehicle: "tank", decal: "none" });
  expect(errors).toEqual([]);
});

test("REQ-058 a rolling vehicle is not changed, and the menu says why", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  await getIn(page, "Car");
  const { car } = await game(page);
  await page.keyboard.down("KeyW");
  // The game runs slower than real time on a slow machine.
  await expect
    .poll(async () => (await game(page)).car.speed, { timeout: 60_000 })
    .toBeGreaterThan(20 * KMH);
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

test("REQ-058 the picnic blanket needs its room, and a hedge under the tank breaks at once", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  const { car } = await game(page);
  // The player sits down beside the car, as close as the red car allows.
  const [left, along] = [Math.cos(car.heading), -Math.sin(car.heading)];
  await place(page, "walker", car.x + 2.3 * left, car.z + 2.3 * along, car.heading - Math.PI / 2);
  await page.keyboard.press("KeyP");
  await expect
    .poll(() => page.evaluate(() => window.__game?.picnic.walkerSeated), { timeout: 60_000 })
    .toBe(true);
  await page.keyboard.press("KeyG");
  await radio(page, "Tank").click();
  await expect(radio(page, "Tank")).toBeChecked();
  await expect(menuOf(page).getByRole("status")).toHaveText("");
  // The tank stands a little aside, and the picnic goes on.
  const aside = (await game(page)).car;
  expect(aside.vehicle).toBe("tank");
  expect(Math.hypot(aside.x - car.x, aside.z - car.z)).toBeGreaterThan(0.5);
  expect(Math.hypot(aside.x - car.x, aside.z - car.z)).toBeLessThan(15);
  expect(await page.evaluate(() => window.__game?.picnic.walkerSeated)).toBe(true);
  await radio(page, "Red car").click();
  await expect(radio(page, "Red car")).toBeChecked();
  await page.keyboard.press("Escape");

  await placeCar(page, HEDGE.x, HEDGE.z, HEDGE.heading, 0);
  await place(page, "walker", HEDGE.x + 4, HEDGE.z - 5, 0);
  await page.keyboard.press("KeyG");
  // The menu opens without the old message.
  await expect(menuOf(page).getByRole("status")).toHaveText("");
  expect(await broken(page)).toEqual([]);
  await radio(page, "Tank").click();
  await expect(radio(page, "Tank")).toBeChecked();
  // Nobody has got in yet.
  expect((await game(page)).mode).toBe("walk");
  expect(await broken(page)).toContain("hedge");
  expect(errors).toEqual([]);
});

/** Between houses and fences the red car has room, and the tank has not. */
const NARROW = [
  { x: -1742.03, z: -621.67, heading: 1.5 },
  { x: -74.06, z: -126.08, heading: 4.1 },
  { x: 384, z: -128.52, heading: 6.01 },
];

test("REQ-058 without room the tank comes to a free place near by, with the player in it", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  const real = loadRealWorld();
  const houses = createCollider(parseCollision(worldFile(real.manifest.files.collision)), []);
  await getIn(page, "Car");
  await allLoaded(page);
  const programs = () => page.evaluate(() => window.__game?.shaderPrograms);
  const eye = () =>
    page.evaluate(() => ({ ...window.__game?.camera.eye }) as { x: number; z: number });
  // Once in place first: the first tank brings shaders of its own, wherever it stands.
  await page.keyboard.press("KeyG");
  await radio(page, "Tank").click();
  await expect(radio(page, "Tank")).toBeChecked();
  await drawnSince(page, (await ticks(page)) + 30);
  await radio(page, "Red car").click();
  await page.keyboard.press("Escape");
  for (const [i, spot] of NARROW.entries()) {
    await placeCar(page, spot.x, spot.z, spot.heading, 0);
    await ticksPassed(page, await ticks(page), 60);
    await drawnSince(page, (await ticks(page)) + 1);
    await page.screenshot({ path: testInfo.outputPath(`narrow-${i}-before.png`), timeout: 60_000 });
    const before = await programs();
    await page.keyboard.press("KeyG");
    await radio(page, "Tank").click();
    await expect(radio(page, "Tank")).toBeChecked();
    await expect(menuOf(page).getByRole("status")).toHaveText("");
    await page.keyboard.press("Escape");
    await drawnSince(page, (await ticks(page)) + 1);
    const { car, mode } = await game(page);
    expect([mode, car.vehicle]).toEqual(["car", "tank"]);
    expect(real.isFree(car.x, car.z, car.heading, tank.length, tank.width)).toBe(true);
    const way = Math.hypot(car.x - spot.x, car.z - spot.z);
    expect(way).toBeGreaterThan(1);
    expect(way).toBeLessThan(40);
    // The view begins anew behind the tank, and not in a house.
    const from = await eye();
    expect(Math.hypot(from.x - car.x, from.z - car.z)).toBeLessThan(20);
    expect(houses.insideFootprint(from.x, from.z)).toBe(false);
    // The search and the new place bring no new shader.
    expect(await programs()).toBe(before);
    const note = page.locator("#call-hint");
    if (way > 15) await expect(note).toHaveText(/^Your vehicle stands nearby[:.]/);
    else await expect(note).toHaveText("");
    await page.screenshot({ path: testInfo.outputPath(`narrow-${i}-after.png`), timeout: 60_000 });
    await page.keyboard.press("KeyG");
    await radio(page, "Red car").click();
    await expect(radio(page, "Red car")).toBeChecked();
    await page.keyboard.press("Escape");
  }
  expect(errors).toEqual([]);
});

test("REQ-058 during a police chase the new vehicle takes over the damage", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await load(page);
  await getIn(page, "Car");
  // Four hits by traffic cars at 40 km/h; within one second only the first one costs health.
  await page.evaluate(() => {
    const car = window.__game?.car;
    if (!car) throw new Error("window.__game is not set");
    const [x, z] = [Math.sin(car.heading), Math.cos(car.heading)];
    const point = [car.x + 2 * x, car.z + 2 * z];
    for (const id of [101, 102, 103, 104]) {
      const detail = { kind: "car", point, normal: [-x, -z], impactSpeed: 40 / 3.6, id };
      window.dispatchEvent(new CustomEvent("traffic-crash", { detail }));
    }
  });
  expect(await page.evaluate(() => window.__game?.police?.phase)).toBe("chasing");
  const { health } = (await game(page)).car;
  expect(health).toBeLessThan(95);
  await page.keyboard.press("KeyG");
  await radio(page, "Buggy").click();
  await expect(radio(page, "Buggy")).toBeChecked();
  expect((await game(page)).car).toMatchObject({ vehicle: "buggy", health });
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
    test(`REQ-058 the stored ${spec.id} drives with its own power`, async ({ page }, testInfo) => {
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
      console.log(`REQ-058 ${spec.id}: ${render.calls} draw calls, ${render.triangles} triangles`);
      expect(render.calls).toBeLessThanOrEqual(MAX_CALLS);
      expect(render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
      // Compare metres at the speed read, not seconds: this holds on a slow machine too.
      const metres = Math.hypot(car.x - start.x, car.z - start.z);
      expect(Math.abs(metres - simulatedDistance(spec, car.speed))).toBeLessThan(3);
      expect(errors).toEqual([]);
    });
  }

  test("REQ-058 the tank presses a tree over from standing", async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const errors = await load(page, "tank");
    await getIn(page, "Tank");
    await placeCar(page, TREE.x, TREE.z - tank.length / 2 - 0.5, 0, 0);
    const from = await ticks(page);
    await ticksPassed(page, from, 60);
    await page.screenshot({ path: testInfo.outputPath("gun-aside.png"), timeout: 60_000 });
    expect(await broken(page)).toEqual([]);
    await holdFor(page, "KeyW", 4);
    expect((await broken(page)).filter((kind) => kind.endsWith("Tree"))).toHaveLength(1);
    expect((await game(page)).car.health).toBe(100);
    expect(errors).toEqual([]);
  });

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
      await withoutPicture(page);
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

    test("REQ-058 the reason for a refusal is in view, and gone the next time", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      await withoutPicture(page);
      const errors = await load(page);
      await getIn(page, "Car");
      const { car } = await game(page);
      await placeCar(page, car.x, car.z, car.heading, 15);
      await page.keyboard.press("KeyG");
      await menuOf(page).getByText("Buggy", { exact: true }).tap();
      const status = menuOf(page).getByRole("status");
      await expect(status).toHaveText("Stop first, then choose again.");
      await page.screenshot({ path: test.info().outputPath(`refused-${name}.png`) });
      const [text, menu] = [await status.boundingBox(), await menuOf(page).boundingBox()];
      if (!text || !menu) throw new Error("no menu");
      console.log(
        `REQ-058 ${name}: message ends at ${text.y + text.height}, menu at ${menu.y + menu.height}`,
      );
      expect(text.y).toBeGreaterThanOrEqual(menu.y);
      expect(text.y + text.height).toBeLessThanOrEqual(menu.y + menu.height);
      expect(text.y + text.height).toBeLessThanOrEqual(viewport.height);
      await page.keyboard.press("Escape");
      await expect(menuOf(page)).toBeHidden();
      await page.keyboard.press("KeyG");
      await expect(menuOf(page)).toBeVisible();
      await expect(status).toHaveText("");
      expect(errors).toEqual([]);
    });
  });
}
