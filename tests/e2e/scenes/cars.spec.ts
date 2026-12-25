// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: every body type of the traffic cars in a row in the open field east of the school, near
// and far. The scene checks the shaders, the draw calls and the triangles of each level of detail.
import { expect, test, type Page } from "../helpers/test";
import { CAR_MIX } from "../../../src/npc/carShapes";
import { MAX_CALLS, MAX_TRIANGLES } from "../helpers/budget";
import { captureSceneFailure, runScene } from "../helpers/scene";
import { contactAt } from "../helpers/sceneWorld";

const Z0 = -335;
/** The cars stand side by side, nose to the west, so far (m) apart. */
const GAP = 2.6;
/** One turn of the mix has every type; the first car of each type stands in the row. */
const FIRST = [...new Set(CAR_MIX)].sort((a, b) => a - b).map((type) => CAR_MIX.indexOf(type));
const place = (index: number, x: number): [number, number, number] => {
  const column = FIRST.indexOf(index);
  // The others of the turn stand far behind the camera.
  if (column < 0) return [x - 400, Z0 + 6 * index, 0];
  return [x, Z0 + GAP * (column - (FIRST.length - 1) / 2), Math.PI];
};

async function mockRow(page: Page, x: number) {
  await page.route("**/world/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { files: Record<string, string> };
    manifest.files.streetlife = "streetlife.json";
    await route.fulfill({ response, json: manifest });
  });
  await page.route("**/world/turnerschule/streetlife.json", (route) =>
    route.fulfill({ json: { parkedCars: CAR_MIX.map((_, index) => place(index, x)) } }),
  );
}
test.afterEach(({ page }, info) => captureSceneFailure(page, info));

const views = [
  { name: "near", x: 265, away: 13, side: 1.5, up: 2.4, from: 0, to: 18 },
  { name: "far", x: 295, away: 65, side: 5, up: 4, from: 60, to: 100 },
] as const;

for (const { name, x, away, side, up, from, to } of views) {
  test(`REQ-077 draws all types of cars in a row, ${name}`, async ({ page }, info) => {
    // The whole row is well inside its level of detail (they change at 20 m, src/npc/carFleet.ts).
    for (const index of FIRST) {
      const distance = Math.hypot(away, up, place(index, x)[1] - (Z0 - side));
      expect(distance).toBeGreaterThan(from);
      expect(distance).toBeLessThan(to);
    }
    await mockRow(page, x);
    const ground = contactAt({ x, z: Z0 });
    const camera = {
      eye: { x: x - away, y: ground + up, z: Z0 - side },
      target: { x, y: ground + 0.7, z: Z0 },
    };
    const scene = { mode: "fly", returnTo: "walk", camera, screenshotCamera: camera } as const;
    const budget = { calls: MAX_CALLS, triangles: MAX_TRIANGLES };
    await runScene(page, info, { ...scene, ticks: 1, inputs: [] }, budget);
    const render = await page.evaluate(() => window.__game?.render);
    console.log(`REQ-077 ${name}: ${JSON.stringify(render)}`);
    await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
    const body = await page.screenshot({ path: info.outputPath(`cars-${name}.png`) });
    await info.attach(`cars-${name}`, { body, contentType: "image/png" });
  });
}
