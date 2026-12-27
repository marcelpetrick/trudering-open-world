// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the graphics card takes the picture away. The game stops, says so, and goes on with the
// same picture when the browser gives it back; without that it offers to load again.
import { expect, test, type Page } from "./helpers/test";
import { draws, drawsOnDemand, goesOn, graphics, moves, player, SLOW } from "./helpers/guard";
import { place } from "./helpers/house";

test.describe.configure({ timeout: 900_000 });
// Without a graphics card the size of the picture decides how long all of this takes.
test.use({ viewport: { width: 480, height: 270 } });

const notice = (page: Page) => page.getByRole("alert");

/** The mean colour of each of 16 x 9 fields of the picture, without the boxes of the page. */
async function fields(page: Page) {
  await draws(page, true);
  await goesOn(page, 2);
  const png = await page.screenshot({
    // A part that fades would still show without the second rule.
    style:
      "body > :not(canvas) { visibility: hidden !important; } * { transition: none !important; }",
    ...SLOW,
  });
  await draws(page, false);
  return page.evaluate(async (base64) => {
    const answer = await fetch(`data:image/png;base64,${base64}`);
    const image = await createImageBitmap(await answer.blob());
    const context = new OffscreenCanvas(16, 9).getContext("2d");
    if (!context) throw new Error("no 2D context");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, 16, 9);
    return [...context.getImageData(0, 0, 16, 9).data].filter((_, i) => i % 4 !== 3);
  }, png.toString("base64"));
}
const difference = (a: readonly number[], b: readonly number[]) =>
  Math.max(...a.map((value, i) => Math.abs(value - (b[i] ?? NaN))));

/** A cat or a cloud changes a field a little; a black sky or missing shadows change it a lot. */
const SAME = 14;

/** Loses the picture; the simulation waits until it is back. */
async function loseAndRestore(page: Page) {
  await graphics(page, "lose");
  await expect(notice(page)).toContainText("The graphics card took the picture away", SLOW);
  const stopped = await player(page);
  await page.waitForTimeout(600);
  expect(await player(page)).toEqual(stopped);
  await graphics(page, "restore");
  await expect(notice(page)).toBeHidden(SLOW);
  await goesOn(page);
  expect((await player(page)).ticks).toBeGreaterThan(stopped.ticks);
  return stopped;
}

/** A street 480 m from the start, so its ground, its roads and its photo tiles load on arrival. */
const FAR = { x: -221.66, z: -431.91, heading: 0.9887 };

const carToFar = (page: Page) =>
  page.evaluate(({ x, z, heading }) => {
    const { __teleport } = window as unknown as {
      __teleport: (who: "car", x: number, z: number, heading: number) => void;
    };
    // Along the street, so that the tank breaks no hedge.
    __teleport("car", x + 9 * Math.sin(heading), z + 9 * Math.cos(heading), heading);
  }, FAR);

async function takeTank(page: Page) {
  // It needs more room than there is at the start.
  await carToFar(page);
  await page.keyboard.press("KeyG");
  await page.getByRole("radio", { name: "Tank" }).check();
  await page.keyboard.press("KeyG");
}

/** The vehicle on the far street, once everything around it is there. */
async function farAway(page: Page) {
  await carToFar(page);
  await place(page, FAR.x, FAR.z, FAR.heading);
  const loaded = () =>
    page.evaluate(() => (window as unknown as { __look: { tiles: string[] } }).__look.tiles.length);
  // The tiles come one per picture, and then the squares of the ground.
  for (let before = -1, now = 0; before !== now; now = await loaded()) {
    before = now;
    await page.waitForTimeout(1000);
    await goesOn(page, 10);
  }
  return fields(page);
}

test("REQ-080 the picture is lost again and again and comes back the same", async ({ page }) => {
  await drawsOnDemand(page);
  // The first loss comes while the world loads. The last step compares with a game without a loss.
  let go: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (go = resolve));
  await page.route(
    (url) => url.pathname.includes("collision.bin"),
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );
  await page.goto("./?teleport&volume=0&quality=high");
  await page.waitForFunction(() => document.querySelector("canvas") && "__look" in window);
  await graphics(page, "lose");
  await expect(notice(page)).toContainText("The graphics card took the picture away", SLOW);
  await graphics(page, "restore");
  await expect(notice(page)).toBeHidden(SLOW);
  go();
  await page.waitForFunction(() => window.__ready === true, null, SLOW);
  const programs = await page.evaluate(() => window.__game?.shaderPrograms ?? 0);
  const first = await fields(page);

  await test.step("twice in a row, with its light and shadows", async () => {
    for (const round of [1, 2]) {
      await loseAndRestore(page);
      expect(await page.evaluate(() => window.__guard?.losses)).toBe(1 + round);
      expect(difference(first, await fields(page)), `round ${round}`).toBeLessThan(SAME);
    }
    expect(await page.evaluate(() => window.__game?.shaderPrograms ?? 0)).toBeLessThanOrEqual(
      programs + 2,
    );
  });

  await test.step("while driving: the car stops and drives on", async () => {
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await player(page)).mode, SLOW).toBe("car");
    await moves(page, 5);
    await page.keyboard.down("KeyW");
    await goesOn(page);
    const stopped = await loseAndRestore(page);
    await page.keyboard.up("KeyW");
    expect(stopped.speed).toBeGreaterThan(0);
    expect((await player(page)).mode).toBe("car");
    await page.keyboard.press("KeyF");
    await expect.poll(async () => (await player(page)).mode, SLOW).toBe("walk");
  });

  // REQ-073: the vehicles, the fine ground, the photo tiles and the roads are made while the game
  // runs. Some of them come after a loss here, and one more loss takes them away again.
  const late = await test.step("what is made after a loss is lost and comes back too", async () => {
    await takeTank(page);
    const before = await farAway(page);
    await loseAndRestore(page);
    expect(difference(before, await farAway(page))).toBeLessThan(SAME);
    return before;
  });

  await test.step("without a restore the player can load the game again", async () => {
    await page.keyboard.press("KeyO");
    await expect(page.getByRole("dialog", { name: "Options" })).toBeVisible(SLOW);
    await graphics(page, "lose");
    const again = page.getByRole("button", { name: "Load again" });
    await expect(notice(page)).toBeVisible(SLOW);
    await expect(again).toBeHidden();
    await expect(again).toBeVisible(SLOW);
    await expect(notice(page)).toContainText("does not give the picture back");
    // The next game starts with the red car, as the first one did.
    await page.evaluate(() => localStorage.removeItem("trudering-open-world.vehicle"));
    await again.click();
    await page.waitForFunction(
      () => window.__ready === true && window.__guard?.losses === 0,
      null,
      SLOW,
    );
  });

  await test.step("a game without a loss looks the same", async () => {
    expect(difference(first, await fields(page))).toBeLessThan(SAME);
    await takeTank(page);
    expect(difference(late, await farAway(page))).toBeLessThan(SAME);
  });
});
