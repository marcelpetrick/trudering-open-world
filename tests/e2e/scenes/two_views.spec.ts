// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: two views of the world, one above the other. Each half has its own camera, its own shadows
// and its own tiles, no shader is made for it, and without the second view everything is as before.
import { expect, test, type Page, type TestInfo } from "../helpers/test";
import { captureSceneFailure, openScene } from "../helpers/scene";

test.describe.configure({ timeout: 300_000 });
test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** Two places in the Reiherweg, 90 m from each other; each looks along the street, to other sides. */
const HERE = { eye: { x: -88, y: 17, z: -91 }, target: { x: -120, y: 14, z: -66 } };
const THERE = { eye: { x: -160, y: 17, z: -35 }, target: { x: -190, y: 14, z: -12 } };
const CAR = { x: -107.4, z: -76.3, heading: -0.909 };

const run = (page: Page, spec: Partial<SceneSpec>) =>
  page.evaluate(
    async (scene) => {
      const game = window.__game;
      if (!game?.runScene) throw new Error("Missing scene hook");
      await game.runScene(scene);
    },
    { hz: 60, seed: 1, inputs: [], ticks: 1, car: CAR, ...spec } as SceneSpec,
  );

/** Opens or closes the second view, plays a tick and draws: the picture and what it has cost. */
async function draw(page: Page, info: TestInfo, name: string, views: readonly SceneCamera[]) {
  const cost = await page.evaluate(async ([camera, second]) => {
    const game = window.__game;
    if (!game?.capture || !camera) throw new Error("Missing capture hook");
    game.capture.second(second);
    // The first tick brings the near maps of the sun to a view, the second one those for far away.
    for (let i = 0; i < 2; i++) {
      await game.capture.frame({ camera });
      game.capture.tick([]);
    }
    await game.capture.frame({ camera });
    if (game.graphics?.errors.length) throw new Error(game.graphics.errors.join());
    return { ...game.render, programs: game.shaderPrograms };
  }, views);
  const png = await page.screenshot({
    path: info.outputPath(`${name}.png`),
    style: "body > :not(canvas) { visibility: hidden !important; }",
  });
  console.log(name, cost);
  return { png, cost };
}

/** The mean difference (0 to 255) of so many rows of two pictures, each from its own row on. */
const difference = (page: Page, a: Buffer, b: Buffer, [fromA, fromB, rows]: readonly number[]) =>
  page.evaluate(
    async ({ files, from, rows }) => {
      const [one, two] = await Promise.all(
        files.map(async (base64, i) => {
          const answer = await fetch(`data:image/png;base64,${base64}`);
          const image = await createImageBitmap(await answer.blob());
          const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
          if (!context) throw new Error("no 2D context");
          context.drawImage(image, 0, 0);
          return context.getImageData(0, from[i] ?? 0, image.width, rows).data;
        }),
      );
      if (!one || !two) throw new Error("no pictures");
      return one.reduce((sum, value, i) => sum + Math.abs(value - (two[i] ?? 0)), 0) / one.length;
    },
    { files: [a, b].map((png) => png.toString("base64")), from: [fromA, fromB], rows: rows ?? 0 },
  );

test("REQ-104 two views by day: each half is the middle of the whole picture of its camera", async ({
  page,
}, info) => {
  await openScene(page, "&quality=high");
  await run(page, { mode: "fly", returnTo: "walk", camera: HERE });
  const alone = await draw(page, info, "day-alone", [HERE]);
  const both = await draw(page, info, "day-both", [HERE, THERE]);
  const after = await draw(page, info, "day-after", [HERE]);
  const there = await draw(page, info, "day-there", [THERE]);

  // No light and no shader more, whatever the second view shows.
  expect(both.cost.programs).toBe(alone.cost.programs);
  expect(both.cost.calls).toBeGreaterThan(alone.cost.calls);
  expect(after.cost).toEqual(alone.cost);
  // As wide as before and half as high, at the same scale. The grass and the dark contact are left out.
  const [top, bottom, wrong] = [
    await difference(page, both.png, alone.png, [0, 135, 270]),
    await difference(page, both.png, there.png, [270, 135, 270]),
    await difference(page, both.png, there.png, [0, 135, 270]),
  ];
  console.log("Differences:", { top, bottom, wrong });
  expect(top).toBeLessThan(4);
  expect(bottom).toBeLessThan(4);
  expect(wrong).toBeGreaterThan(15);
  // Only the clouds have drifted for some ticks.
  expect(await difference(page, after.png, alone.png, [0, 0, 540])).toBeLessThan(0.01);
});

test("REQ-104 two views at night: the lamps shine near each of them", async ({ page }, info) => {
  await openScene(page, "&quality=high&time=night");
  await run(page, { mode: "car", screenshotCamera: HERE });
  const alone = await draw(page, info, "night-alone", [HERE]);
  const both = await draw(page, info, "night-both", [HERE, THERE]);
  const there = await draw(page, info, "night-there", [THERE]);
  expect(both.cost.programs).toBe(alone.cost.programs);
  const [top, bottom] = [
    await difference(page, both.png, alone.png, [0, 135, 270]),
    await difference(page, both.png, there.png, [270, 135, 270]),
  ];
  console.log("Differences:", { top, bottom });
  expect(top).toBeLessThan(4);
  expect(bottom).toBeLessThan(4);
});
