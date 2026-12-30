// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: the crowd and the traffic grow and shrink in the built game. The computer of a test says
// nothing about that of a player, so the test makes the times up; the steps of the game are the clock.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { drawsOnDemand, open, playFast, SLOW } from "./helpers/guard";
import { allLoaded } from "./helpers/simTime";

const expect = baseExpect.configure(SLOW);
test.describe.configure({ timeout: 600_000 });
test.use({ viewport: { width: 640, height: 360 } });

const now = (page: Page) =>
  page.evaluate(() => {
    const { crowd, npc } = window.__game ?? {};
    if (!crowd || !npc) throw new Error("no crowd in the test hook");
    const { level, most, grows, reason, reading } = crowd;
    const steps = crowd.changes.map((change) => [change.from, change.to, change.reason]);
    const { cars, pedestrians } = npc;
    return { level, most: { ...most }, grows, reason, reading, steps, cars, pedestrians };
  });

/** From now on each window of the governor shows this work of the processor (ms). */
const work = (page: Page, busy: number) =>
  page.evaluate((busy) => {
    const pretend = window.__game?.crowd?.pretend;
    if (!pretend) throw new Error("the game takes no made-up times");
    pretend({ busy, card: 5, late: 0 });
  }, busy);

/** Notes everybody who is gone from one picture to the next, and how far from the player they were. */
const watchWhoLeaves = (page: Page) =>
  page.evaluate(() => {
    const gone: number[] = [];
    Object.assign(window, { __gone: gone });
    let before = new Map<number, number>();
    const look = () => {
      const { npc, player } = window.__game ?? {};
      if (npc && player) {
        const all = [...npc.states.cars, ...npc.states.pedestrians];
        const here = new Map(
          all.map(({ id, x, z }) => [id, Math.hypot(x - player.x, z - player.z)]),
        );
        for (const [id, away] of before) if (!here.has(id)) gone.push(away);
        before = here;
      }
      requestAnimationFrame(look);
    };
    look();
  });
const whoLeft = (page: Page) =>
  page.evaluate(() => (window as unknown as { __gone: number[] }).__gone);

test("REQ-091 more people and cars come while there is time, and leave again under load", async ({
  page,
}) => {
  await drawsOnDemand(page);
  await playFast(page, 3);
  await open(page, "?npc=1&crowd=auto&quality=low&volume=0");
  await allLoaded(page);
  await work(page, 10);
  await watchWhoLeaves(page);

  await test.step("the numbers of the start hold without spare time", async () => {
    await expect.poll(async () => (await now(page)).reading?.busy).toBe(10);
    expect(await now(page)).toMatchObject({
      ...{ level: 0, most: { people: 125, cars: 16 }, grows: false, reason: "start" },
      steps: [],
    });
    // A car that drives out of the ring is gone for a moment, until the next one comes out of view.
    await expect.poll(async () => (await now(page)).cars).toBe(16);
    expect((await now(page)).pedestrians).toBeLessThanOrEqual(125);
  });

  await test.step("with spare time both grow to the last level", async () => {
    await work(page, 4);
    await expect.poll(async () => (await now(page)).level).toBe(2);
    // The level allows 24 cars, but the streets around the start point have room for 21 (A-342).
    await expect.poll(async () => (await now(page)).cars).toBe(21);
    await expect.poll(async () => (await now(page)).pedestrians).toBeGreaterThan(160);
    expect(await now(page)).toMatchObject({
      ...{ most: { people: 250, cars: 24 }, grows: true, reason: "spare" },
      steps: [
        [0, 1, "spare"],
        [1, 2, "spare"],
      ],
    });
  });

  await test.step("under lasting load only those leave who are far away", async () => {
    await work(page, 20);
    await expect.poll(async () => (await now(page)).level).toBe(0);
    await expect.poll(async () => (await now(page)).pedestrians).toBeLessThanOrEqual(125);
    expect(await now(page)).toMatchObject({ grows: false, reason: "load" });
    const left = await whoLeft(page);
    expect(left.length).toBeGreaterThan(20);
    // They may have walked a little since the picture before.
    expect(Math.min(...left)).toBeGreaterThan(110);
  });

  await test.step("after the fall nobody new comes for 60 s, although there is time again", async () => {
    await work(page, 4);
    // A quick computer plays the 60 s before the test can look, so the times of the changes count.
    await expect.poll(async () => (await now(page)).level).toBeGreaterThan(0);
    const changes = await page.evaluate(() =>
      (window.__game?.crowd?.changes ?? []).map(({ at, reason }) => ({ at, reason })),
    );
    const fall = changes.findLastIndex(({ reason }) => reason === "load");
    const [last, next] = changes.slice(fall, fall + 2);
    expect(next?.reason).toBe("spare");
    expect((next?.at ?? 0) - (last?.at ?? 0)).toBeGreaterThanOrEqual(60);
  });
});

test("REQ-103 the crowd adapts while the menu's vehicles are made, also without idle callbacks", async ({
  page,
}) => {
  await drawsOnDemand(page);
  // Safari does not tell when the page has nothing to do.
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "requestIdleCallback");
  });
  await open(page, "?npc=1&crowd=auto&quality=low&volume=0");
  expect(await page.evaluate(() => "requestIdleCallback" in window)).toBe(false);
  // The governor reads its first times while these vehicles are still to come.
  const first = await page.waitForFunction(
    () => {
      const { crowd, loading } = window.__game ?? {};
      return crowd?.reading && { loading };
    },
    null,
    SLOW,
  );
  expect((await first.jsonValue())?.loading).toBe(1);
  // They need some hundred turns: seconds, not minutes.
  await page.waitForFunction(() => window.__game?.loading === 0, null, { timeout: 120_000 });
});
