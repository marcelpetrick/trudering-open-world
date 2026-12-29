// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: on a slow graphics card the picture gets smaller on the way, it is full for a player who
// stands still, and an option turns that off. The test makes the times up (governor.spec.ts); the steps
// of the game are the clock.
import { expect as baseExpect, test, type Page } from "./helpers/test";
import { drawsOnDemand, open, playFast, SLOW } from "./helpers/guard";
import { allLoaded, ticks, ticksPassed, TICKS_PER_SECOND } from "./helpers/simTime";

const expect = baseExpect.configure(SLOW);
test.describe.configure({ timeout: 600_000 });
test.use({ viewport: { width: 640, height: 360 } });

const now = (page: Page) =>
  page.evaluate(() => {
    const size = window.__game?.pictureSize;
    if (!size) throw new Error("no size of the picture in the test hook");
    const pixels = (name: string) => {
      const canvas = document.querySelector<HTMLCanvasElement>(name);
      return canvas ? canvas.width / canvas.clientWidth : undefined;
    };
    const changes = size.changes.map(({ from, to, reason }) => [from, to, reason]);
    return { picture: pixels("body > canvas"), map: pixels("#minimap"), changes };
  });
const picture = async (page: Page) => (await now(page)).picture;

/** From now on the card needs this long for each picture (ms). */
const card = (page: Page, card: number) =>
  page.evaluate((card) => {
    const pretend = window.__game?.crowd?.pretend;
    if (!pretend) throw new Error("the game takes no made-up times");
    pretend({ busy: 5, card, late: 0, median: card });
  }, card);

const seconds = async (page: Page, time: number) =>
  ticksPassed(page, await ticks(page), time * TICKS_PER_SECOND);

test("REQ-073 the picture gets smaller on a slow graphics card, but not for who stands still", async ({
  page,
}) => {
  await drawsOnDemand(page);
  await playFast(page, 3);
  await open(page, "?npc=1&crowd=auto&quality=low&volume=0&teleport");
  await allLoaded(page);
  // In this low window the small map has more pixels than the page.
  const { map } = await now(page);
  await card(page, 50);

  await test.step("standing still it is sharp, however slow the card is", async () => {
    await seconds(page, 20);
    expect(await now(page)).toEqual({ picture: 1, map, changes: [] });
  });

  await test.step("on the way it gets smaller, and the page over it stays sharp", async () => {
    // 60 m of a street without anything in the way.
    await page.evaluate(() => {
      const { __teleport } = window as unknown as {
        __teleport: (who: "walker", x: number, z: number, heading: number) => void;
      };
      __teleport("walker", -95.4, -76.4, -0.855);
    });
    await page.keyboard.down("KeyW");
    await expect.poll(() => picture(page)).toBe(0.85);
    // The smaller picture helps.
    await card(page, 38);
    await seconds(page, 8);
    expect(await now(page)).toEqual({ picture: 0.85, map, changes: [[1, 0.85, "load"]] });
  });

  await test.step("it is full again as soon as the player stands still", async () => {
    await page.keyboard.up("KeyW");
    await expect.poll(() => picture(page)).toBe(1);
    expect((await now(page)).changes.at(-1)).toEqual([0.85, 1, "rest"]);
  });

  await test.step("the option turns it off", async () => {
    await page.keyboard.press("KeyO");
    await page.getByRole("checkbox", { name: "Smooth picture", exact: true }).click();
    await page.keyboard.press("KeyO");
    await card(page, 50);
    await page.keyboard.down("KeyS");
    await seconds(page, 25);
    expect(await now(page)).toEqual({ picture: 1, map, changes: [] });
    await page.keyboard.up("KeyS");
  });
});
