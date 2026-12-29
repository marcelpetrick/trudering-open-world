// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: the edge of the map in the built game. Whoever crosses the red line flies back, in the car
// and on foot. The rules and all places along the edge are in tests/unit/border.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { draws, drawsOnDemand, goesOn, open, playFast, SLOW } from "./helpers/guard";
import { allLoaded } from "./helpers/simTime";

const expect = baseExpect.configure(SLOW);
test.describe.configure({ timeout: 600_000 });
test.use({ viewport: { width: 640, height: 360 } });

/** On the street in the east, 22 m before the red line; the heading leads straight out. */
const EAST = { x: 965.4, z: 122.2, heading: 1.331 };
const LINE = 22;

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

const put = (page: Page, who: "car" | "walker", speed: number) =>
  page.evaluate(
    ([who, x, z, heading, speed]) => {
      const { __teleport } = window as unknown as {
        __teleport: (who: string, ...pose: readonly number[]) => void;
      };
      __teleport(who, x, z, heading, speed);
    },
    [who, EAST.x, EAST.z, EAST.heading, speed] as const,
  );

/** Holds W until the edge has thrown so many times, and waits for the landing. */
async function flies(page: Page, throws: number) {
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await now(page)).edge.throws).toBe(throws);
  await page.keyboard.up("KeyW");
  await expect.poll(async () => (await now(page)).edge.flying).toBe(false);
  return now(page);
}

/** Metres from the place where the way of the test crosses the red line. */
const back = ({ x, z }: { readonly x: number; readonly z: number }) =>
  Math.hypot(
    x - EAST.x - LINE * Math.sin(EAST.heading),
    z - EAST.z - LINE * Math.cos(EAST.heading),
  );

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
    expect(back(car)).toBeGreaterThan(78);
    expect(back(car)).toBeLessThan(122);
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
    expect(back(player)).toBeGreaterThan(78);
    expect(back(player)).toBeLessThan(122);
  });
});
