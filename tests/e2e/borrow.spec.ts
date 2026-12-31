// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: bicycles stand in the streets. Who walks up to one rides it, F gets off, and it takes the
// player again only after they have been away from it. The own vehicle stays where it is.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";
import { playFast } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { hitTraffic, load, startChase, type Pose } from "./helpers/police";
import { allLoaded, drawnNow, drawnSince, ticks, ticksPassed } from "./helpers/simTime";
import * as street from "./helpers/street";
import { POUND } from "../../src/police/quiz";

/** A loaded machine needs some seconds for a frame. */
const expect = baseExpect.configure({ timeout: 60_000 });

const now = (page: Page) =>
  page.evaluate(() => {
    const { mode, car, player, take, bikes, render } = window.__game ?? {};
    if (!mode || !car || !player || !take || !bikes || !render)
      throw new Error("window.__game is not set");
    return {
      ...{ mode, take, bikes, render: { ...render }, player: { x: player.x, z: player.z } },
      car: { x: car.x, z: car.z, vehicle: car.vehicle, speed: car.speed, colour: car.colour },
    };
  });
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

test("REQ-101 the player gets on a bicycle at the station by itself, rides it and leaves it", async ({
  page,
}, info) => {
  test.setTimeout(400_000);
  const picture = async (name: string) => {
    await drawnNow(page);
    await page.screenshot({ path: info.outputPath(`${name}.png`), timeout: 60_000 });
  };
  await page.goto("./?teleport");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  await allLoaded(page);

  const before = await now(page);
  expect(before.bikes.places.length).toBeGreaterThanOrEqual(410);
  expect(before.bikes).toMatchObject({ riding: undefined, moved: [] });
  const index = before.bikes.places.findIndex(({ kind }) => kind === "station");
  const bike = before.bikes.places[index];
  if (!bike) throw new Error("no bicycle at the station");

  // Put right beside it, nothing happens: the player has not come here by foot.
  const from = (metres: number) => ({
    x: bike.x + metres * Math.sin(bike.heading),
    z: bike.z + metres * Math.cos(bike.heading),
    heading: bike.heading + Math.PI,
  });
  const put = (metres: number) =>
    page.evaluate(({ x, z, heading }) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "walker" | "car", x: number, z: number, heading: number) => void;
      };
      __teleport("walker", x, z, heading);
    }, from(metres));
  await put(1.7);
  await ticksPassed(page, await ticks(page), 30);
  expect((await now(page)).mode).toBe("walk");

  await put(4.5);
  await drawnSince(page, (await ticks(page)) + 30);
  await picture("1-standing");
  const standing = await now(page);
  expect(standing.bikes.drawn.near).toBeGreaterThan(0);
  expect(standing.render.calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(standing.render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);

  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await now(page)).mode, { intervals: [50] }).toBe("car");
  await page.keyboard.up("KeyW");
  await picture("2-getting-on");
  const on = await now(page);
  expect(on.car.vehicle).toBe("bicycle");
  expect(on.bikes.riding).toBeDefined();
  const ridden = on.bikes.riding as number;
  expect(on.car.colour).toBe(before.bikes.places[ridden]?.hex);
  // The own vehicle is no car that the player has left for good.
  expect(on.take.left).toEqual([]);
  await expect(page.locator("#mode")).toContainText("Bicycle");

  await page.keyboard.down("KeyW");
  await expect
    .poll(
      async () => {
        const { car } = await now(page);
        return apart(car, on.car) > 3 && car.speed > 1.5;
      },
      { intervals: [50] },
    )
    .toBe(true);
  await page.keyboard.up("KeyW");
  await picture("3-riding");

  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode).toBe("walk");
  await drawnSince(page, (await ticks(page)) + 60);
  await picture("4-left-behind");
  const off = await now(page);
  // The player stands beside it and does not get on again.
  expect(off.mode).toBe("walk");
  expect(off.bikes).toMatchObject({ riding: undefined, moved: [ridden] });
  const left = off.bikes.places[ridden];
  if (!left) throw new Error("the bicycle is gone");
  expect(left.home).toBe(false);
  expect(apart(left, off.player)).toBeLessThan(1.5);
  // Their own vehicle is theirs again, where it was at the start.
  expect(off.car).toMatchObject({ ...before.car, vehicle: "hatchback" });
  expect(off.take.left).toEqual([]);
});

/** A free run of 7 m up to a trunk, facing +z. */
const BEFORE_A_TREE: Pose = { x: -84.5, z: -101.9, heading: 0 };
/** A street far from the start, with room for a car. */
const FAR: Pose = { x: -1059.66, z: 787.38, heading: -2.7095 };

test("REQ-101, REQ-100 a crash, the vehicle menu and a catch by the police on a borrowed bicycle", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await withoutPicture(page);
  await playFast(page, 3);
  const errors = await load(page, "&volume=0&quiz=6x7", { arrestScene: false });
  await allLoaded(page);
  const state = () => street.now(page);
  const start = await state();
  const own = { x: start.car.x, z: start.car.z, vehicle: "hatchback", health: 100 };

  await test.step("a trunk and a car stop it, and nothing breaks, nor the own car", async () => {
    const ridden = await street.getOnBicycle(page);
    await street.put(page, "car", BEFORE_A_TREE, 6);
    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await state()).car.z).toBeGreaterThan(BEFORE_A_TREE.z + 3);
    await expect.poll(async () => Math.abs((await state()).car.speed)).toBeLessThan(0.1);
    await page.keyboard.up("KeyW");
    await hitTraffic(page);
    const after = await state();
    expect(after).toMatchObject({ mode: "car", car: { health: 100, wreck: false } });
    expect(after.bikes.riding).toBe(ridden);
    expect(after.car.z).toBeLessThan(BEFORE_A_TREE.z + 7);
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await state()).mode).toBe("walk");
    const off = await state();
    expect(off.car).toMatchObject(own);
    expect(off.bikes.moved).toEqual([ridden]);
    expect(apart(off.bikes.places[ridden] as Pose, after.car)).toBeLessThan(0.5);
  });

  await test.step("the menu gives a car there, the bicycle goes back to its place", async () => {
    const ridden = await street.getOnBicycle(page);
    const { x, z } = start.bikes.places[ridden] as Pose;
    await street.put(page, "car", FAR);
    await page.keyboard.press("KeyG");
    const menu = page.getByRole("dialog", { name: "Vehicles" });
    await expect(menu.getByRole("radio", { name: "Buggy" })).toBeVisible();
    await expect(menu.locator('input[name="vehicle"]:checked')).toHaveCount(0);
    await menu.getByRole("radio", { name: "Buggy" }).click();
    await expect.poll(async () => (await state()).car.vehicle).toBe("buggy");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect.poll(async () => (await state()).bikes.riding).toBeUndefined();
    const { mode, car, bikes, take } = await state();
    expect(mode).toBe("car");
    expect(apart(car, FAR)).toBeLessThan(1);
    expect(bikes.places[ridden]).toMatchObject({ x, z, home: true });
    // The car that waited is gone: the buggy has taken its place.
    expect(take.left).toEqual([]);
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await state()).mode).toBe("walk");
    expect((await state()).car.vehicle).toBe("buggy");
  });

  await test.step("caught on it, a wrong answer: the bicycle stays there, the own car is impounded", async () => {
    const ridden = await street.getOnBicycle(page);
    await street.put(page, "car", BEFORE_A_TREE);
    await startChase(page);
    const question = page.getByRole("dialog", { name: "The police have a question" });
    await expect(question).toBeVisible({ timeout: 120_000 });
    const caught = await state();
    expect(caught).toMatchObject({ mode: "car", car: { vehicle: "bicycle", health: 100 } });
    await page.keyboard.type("41");
    await page.keyboard.press("Enter");
    await expect(question).toBeHidden({ timeout: 120_000 });
    const home = await state();
    expect(home).toMatchObject({
      mode: "walk",
      quiz: { away: true, impounded: true },
      car: { vehicle: "buggy", x: POUND.x, z: POUND.z },
    });
    expect(apart(home.player, start.player)).toBeLessThan(5);
    expect(home.bikes.riding).toBeUndefined();
    expect(home.bikes.moved).toContain(ridden);
    expect(apart(home.bikes.places[ridden] as Pose, caught.car)).toBeLessThan(0.5);
    expect(home.take.left).toEqual([]);
  });
  expect(errors).toEqual([]);
});
