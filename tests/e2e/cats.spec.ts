// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-008: two cats follow the walking player within 6 m, and they hide while the player drives.
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 720 } });

const FOLLOW_LIMIT = 6;
interface Point {
  x: number;
  z: number;
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

test("two cats follow the walker and hide in the car", async ({ page }, testInfo) => {
  // Software WebGL can simulate slower than real time under load: the route waits for distances.
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });

  const sample = () =>
    page.evaluate(() => {
      const game = window.__game;
      if (!game) throw new Error("Missing game state");
      return { player: game.player, car: game.car, cats: game.cats };
    });
  const maxGap = ({ player, cats }: Awaited<ReturnType<typeof sample>>) =>
    Math.max(...cats.map((cat) => (cat ? distance(player, cat) : Infinity)));

  await expect.poll(async () => maxGap(await sample())).toBeLessThanOrEqual(FOLLOW_LIMIT);
  const start = await sample();
  const body = await page.screenshot({ path: testInfo.outputPath("cats.png") });
  await testInfo.attach("cats", { body, contentType: "image/png" });

  // At spawn, the white and red cats sit on either side of the lower centre of the frame.
  const [whitePixels, redPixels] = await page.evaluate(async (base64) => {
    const image = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${base64}`)).blob(),
    );
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
    if (!context) throw new Error("Missing screenshot canvas");
    context.drawImage(image, 0, 0);
    image.close();

    const count = (left: number, matches: (r: number, g: number, b: number) => boolean) => {
      const { data } = context.getImageData(left, 565, 65, 80);
      let pixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (matches(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0)) pixels++;
      }
      return pixels;
    };

    return [
      count(
        480,
        (r, g, b) => Math.min(r, g, b) > 140 && Math.max(r, g, b) - Math.min(r, g, b) < 18,
      ),
      count(735, (r, g, b) => r > g + 30 && g > b + 12),
    ];
  }, body.toString("base64"));
  expect(whitePixels).toBeGreaterThan(300);
  expect(redPixels).toBeGreaterThan(300);

  async function travel(metres: number, run: boolean) {
    const before = await sample();
    let furthestGap = maxGap(before);
    await page.keyboard.down("KeyS");
    if (run) await page.keyboard.down("Shift");
    try {
      await expect
        .poll(
          async () => {
            const current = await sample();
            furthestGap = Math.max(furthestGap, maxGap(current));
            return distance(before.player, current.player);
          },
          { intervals: [100], timeout: 20_000 },
        )
        .toBeGreaterThan(metres);
    } finally {
      if (run) await page.keyboard.up("Shift");
      await page.keyboard.up("KeyS");
    }

    const after = await sample();
    expect(Math.max(furthestGap, maxGap(after))).toBeLessThanOrEqual(FOLLOW_LIMIT);
    for (const [index, cat] of before.cats.entries()) {
      const moved = after.cats[index];
      expect(cat && moved ? distance(cat, moved) : 0).toBeGreaterThan(0.5);
    }
    return after;
  }

  // Move away from the parked car, then sprint farther in the same direction.
  await travel(2, false);
  const end = await travel(5, true);
  expect(distance(start.player, end.player)).toBeGreaterThan(5);

  // Return to the car, enter it, then get out and check that both cats come back.
  await page.keyboard.down("KeyW");
  await page.keyboard.down("Shift");
  try {
    await expect
      .poll(
        async () => {
          const { player, car } = await sample();
          return distance(player, car);
        },
        { intervals: [100], timeout: 20_000 },
      )
      .toBeLessThan(3);
  } finally {
    await page.keyboard.up("Shift");
    await page.keyboard.up("KeyW");
  }
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await expect.poll(async () => (await sample()).cats).toEqual([undefined, undefined]);
  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("walk");
  await expect.poll(async () => maxGap(await sample())).toBeLessThanOrEqual(FOLLOW_LIMIT);
  expect(errors).toEqual([]);
});
