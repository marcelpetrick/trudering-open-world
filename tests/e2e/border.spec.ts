// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: the edge of the map in the built game. Whoever crosses the red line flies back, in the car, on
// foot, on a borrowed bicycle and on the pogo stick, but not in the airplane. The rules and all places
// along the edge are in tests/unit/border.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { draws, drawsOnDemand, goesOn, open, playFast, SLOW } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { allLoaded, ticks, ticksPassed, TICKS_PER_SECOND } from "./helpers/simTime";
import {
  apart,
  beside,
  beyondLine,
  EAST,
  fromLine,
  now as streets,
  put as place,
} from "./helpers/street";

const expect = baseExpect.configure(SLOW);
test.describe.configure({ timeout: 600_000 });
test.use({ viewport: { width: 640, height: 360 } });

const now = (page: Page) =>
  page.evaluate(() => {
    const game = window.__game;
    if (!game?.edge) throw new Error("no edge of the map in the test hook");
    const { car, player, edge, mode } = game;
    return {
      car: { x: car.x, z: car.z, speed: car.speed, health: car.health },
      player: { x: player.x, z: player.z },
      edge: { posts: edge.posts, throws: edge.throws, flying: edge.flying },
      mode,
    };
  });

const put = (page: Page, who: "car" | "walker", speed: number) => place(page, who, EAST, speed);

/** Holds W until the edge has thrown so many times, and waits for the landing. */
async function flies(page: Page, throws: number) {
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await now(page)).edge.throws).toBe(throws);
  await page.keyboard.up("KeyW");
  await expect.poll(async () => (await now(page)).edge.flying).toBe(false);
  return now(page);
}

test("REQ-102 whoever crosses the red line at the edge flies back about 100 m", async ({
  page,
}, info) => {
  const picture = async (name: string) => {
    await draws(page, true);
    await goesOn(page, 2);
    await info.attach(name, { body: await page.screenshot(SLOW), contentType: "image/png" });
    await draws(page, false);
  };
  await drawsOnDemand(page);
  await playFast(page, 2);
  await open(page);
  await allLoaded(page);

  await test.step("far from the edge nothing shows", async () => {
    await goesOn(page, 3);
    expect((await now(page)).edge).toEqual({ posts: 0, throws: 0, flying: false });
  });

  await test.step("in the car, which stays whole and stands on its wheels", async () => {
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await now(page)).mode).toBe("car");
    await put(page, "car", 0);
    await expect.poll(async () => (await now(page)).edge.posts).toBeGreaterThan(0);
    await picture("the red line");
    const { health } = (await now(page)).car;
    await put(page, "car", 15);
    const { car } = await flies(page, 1);
    expect(fromLine(car)).toBeGreaterThan(78);
    expect(fromLine(car)).toBeLessThan(122);
    expect(car).toMatchObject({ speed: 0, health });
    await expect(page.locator("#border-notice")).not.toBeEmpty();
    await picture("after the landing");
  });

  await test.step("the car drives on", async () => {
    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await now(page)).car.speed).toBeGreaterThan(2);
    await page.keyboard.up("KeyW");
  });

  await test.step("on foot", async () => {
    await page.keyboard.down("Space");
    await expect.poll(async () => Math.abs((await now(page)).car.speed)).toBeLessThan(0.1);
    await page.keyboard.up("Space");
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await now(page)).mode).toBe("walk");
    await put(page, "walker", 0);
    const { player } = await flies(page, 2);
    expect(fromLine(player)).toBeGreaterThan(78);
    expect(fromLine(player)).toBeLessThan(122);
  });
});

test("REQ-102 the bicycle and the pogo stick fly back too, with the cats and an errand; the airplane goes on", async ({
  page,
}) => {
  await withoutPicture(page);
  await playFast(page, 3);
  await open(page);
  await allLoaded(page);
  const errand = () => page.evaluate(() => window.__game?.missions?.phase);
  await expect.poll(errand).toBe("offered");
  await page.keyboard.press("KeyE");
  await expect.poll(errand).toBe("running");

  await test.step("on a borrowed bicycle, which stays the player's", async () => {
    const bike = (await streets(page)).bikes.places.find(({ kind }) => kind === "station");
    if (!bike) throw new Error("no bicycle at the station");
    await place(page, "walker", beside(bike, 4.5, 0, Math.PI));
    await ticksPassed(page, await ticks(page), 30);
    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await streets(page)).bikes.riding).toBeDefined();
    await page.keyboard.up("KeyW");
    const { riding } = (await streets(page)).bikes;
    await put(page, "car", 5);
    const clock = () =>
      page.evaluate(() => {
        const { ticks = NaN, missions } = window.__game ?? {};
        return { ticks, phase: missions?.phase, seconds: missions?.seconds ?? NaN };
      });
    const before = await clock();
    const { car } = await flies(page, 1);
    // The errand and its clock go on in the air.
    const after = await clock();
    expect(after.phase).toBe("running");
    const played = (after.ticks - before.ticks) / TICKS_PER_SECOND;
    expect(played).toBeGreaterThan(4);
    expect(Math.abs(Math.abs(after.seconds - before.seconds) - played)).toBeLessThan(0.1);
    expect(fromLine(car)).toBeGreaterThan(78);
    expect(fromLine(car)).toBeLessThan(122);
    const landed = await streets(page);
    expect(landed).toMatchObject({ mode: "car", bikes: { riding }, car: { vehicle: "bicycle" } });
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await now(page)).mode).toBe("walk");
  });

  await test.step("on the pogo stick, and both cats are there after it", async () => {
    await put(page, "walker", 0);
    await page.keyboard.press("KeyJ");
    const pogo = () => page.evaluate(() => window.__game?.pogo !== undefined);
    await expect.poll(pogo).toBe(true);
    const { player } = await flies(page, 2);
    expect(fromLine(player)).toBeGreaterThan(78);
    expect(fromLine(player)).toBeLessThan(122);
    expect(await pogo()).toBe(true);
    const cats = () => page.evaluate(() => [...(window.__game?.cats ?? [])]);
    await expect
      .poll(async () => (await cats()).map((cat) => cat && apart(cat, player) < 15))
      .toEqual([true, true]);
    await page.keyboard.press("KeyJ");
    await expect.poll(pogo).toBe(false);
  });

  await test.step("the airplane and the parachute keep their way", async () => {
    await put(page, "walker", 0);
    await page.keyboard.press("KeyV");
    await expect.poll(async () => (await now(page)).mode).toBe("fly");
    const plane = () => page.evaluate(() => window.__game?.plane);
    for (const key of ["KeyW", "Space"]) await page.keyboard.down(key);
    await expect.poll(async () => beyondLine((await plane()) ?? EAST)).toBeGreaterThan(30);
    for (const key of ["KeyW", "Space"]) await page.keyboard.up(key);
    expect((await now(page)).edge).toMatchObject({ throws: 2, flying: false });
    await page.keyboard.press("KeyV");
    const chute = () => page.evaluate(() => window.__game?.chute);
    expect(await chute()).toBeDefined();
    await ticksPassed(page, await ticks(page), 60);
    expect(await chute()).toBeDefined();
    expect((await now(page)).edge).toMatchObject({ throws: 2, flying: false });
  });
});
