// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080, REQ-098, REQ-099, REQ-102: ten equal rounds of a taken car, a race and a throw at the red
// line leave no more memory in use than the first ones, as long_play.spec.ts does for the older parts.
import { open, playFast, SLOW } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { GATES } from "./helpers/race";
import { allLoaded, drawnNow } from "./helpers/simTime";
import { apart, beside, EAST, now, parkedCars, put } from "./helpers/street";
import { expect as baseExpect, test, type Page } from "./helpers/test";

const expect = baseExpect.configure(SLOW);

const ROUNDS = 10;
/** Two cars that the player has left stay (REQ-098), so from this round on the number is even. */
const EVEN = 4;
/**
 * The most that the six rounds after it may add. On 2026-12-29 they added no geometry; taken cars that
 * stay in memory added 8, and the gates of the races 18.
 */
const MOST = { geometries: 3, textures: 1, programs: 1, megabytes: 4 };

type Parked = Awaited<ReturnType<typeof parkedCars>>;

/** Takes this parked car, starts a race with it, stops it, and flies back from the red line. */
async function round(page: Page, car: Parked[number], throws: number) {
  await put(page, "walker", beside(car, 0, 2.2));
  await expect.poll(async () => (await now(page)).take.offers).toBe("parked");
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode).toBe("car");

  await put(page, "car", beside(GATES[0] as Parked[number], -8, 0));
  await expect.poll(async () => (await now(page)).race.offer).toBe("start");
  await page.keyboard.press("KeyE");
  expect((await now(page)).race.track).toBe("short");
  await drawnNow(page);
  await page.keyboard.press("KeyE");
  expect((await now(page)).race.track).toBeUndefined();

  await put(page, "car", EAST, 15);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => (await now(page)).edge.throws).toBe(throws);
  await page.keyboard.up("KeyW");
  await expect.poll(async () => (await now(page)).edge.flying).toBe(false);
  await page.keyboard.press("KeyF");
  await expect.poll(async () => (await now(page)).mode).toBe("walk");
  await drawnNow(page);
}

test("REQ-080 ten taken cars, ten races and ten throws leave no more memory in use", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await withoutPicture(page);
  await playFast(page, 6);
  const parked = parkedCars(page);
  await open(page);
  await allLoaded(page);
  const devtools = await page.context().newCDPSession(page);
  const inUse = async () => {
    await devtools.send("HeapProfiler.collectGarbage");
    const { usedSize } = await devtools.send("Runtime.getHeapUsage");
    const memory = await page.evaluate(() => window.__game?.memory);
    if (!memory) throw new Error("window.__game is not set");
    const { geometries, textures, programs } = memory;
    return { geometries, textures, programs, megabytes: usedSize / 1e6 };
  };
  // Cars of one street, so that every round sees the same part of the town.
  const all = await parked;
  const near = all
    .map((one) => all.filter((other) => apart(one, other) < 200))
    .find((street) => street.length >= ROUNDS)
    ?.slice(0, ROUNDS);
  if (!near) throw new Error("no street with so many parked cars");
  // three.js counts a geometry from its first picture on, so every place is seen once before.
  for (const car of near) {
    await put(page, "walker", beside(car, 0, 2.2));
    await drawnNow(page);
  }
  const used: Awaited<ReturnType<typeof inUse>>[] = [];
  for (const [index, car] of near.entries()) {
    await round(page, car, index + 1);
    used.push(await inUse());
  }
  const played = JSON.stringify(used);
  test.info().annotations.push({ type: "memory", description: played });
  expect((await now(page)).take.left.length).toBeLessThanOrEqual(3);
  const [before, after] = [used[EVEN - 1], used.at(-1)];
  if (!before || !after) throw new Error("no rounds");
  for (const [kind, most] of Object.entries(MOST) as [keyof typeof MOST, number][])
    expect(after[kind] - before[kind], `${kind} after ${played}`).toBeLessThanOrEqual(most);
});
