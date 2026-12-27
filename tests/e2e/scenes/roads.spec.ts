// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "../helpers/test";
import { captureSceneFailure, runScene } from "../helpers/scene";
import { pixelRatios } from "../helpers/scenePixels";
import { contactAt, drawnTerrainAt } from "../helpers/sceneWorld";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

test("REQ-017 Turnerstraße junction shows textured roads and supports the walker and car", async ({
  page,
}, info) => {
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  const textures = new Map<string, number>();
  page.on("response", (response) => {
    const file = new URL(response.url()).pathname.split("/textures/roads/")[1];
    if (file) textures.set(file, response.status());
  });
  const { last } = await runScene(page, info, {
    mode: "walk",
    player: { x: -88, z: -91, heading: 2 },
    car: { x: -78, z: -96, heading: 2.2 },
    ticks: 1,
    inputs: [],
    // Look towards the Reiherweg junction from the south-west.
    screenshotCamera: {
      eye: { x: -93, y: 21, z: -83 },
      target: { x: -79, y: 13.6, z: -96 },
    },
  });
  // One worker for the streets, and one that lays the yard of the Turnerschule and then ends.
  expect(workers).toEqual([
    expect.stringMatching(/roadViewWorker[-.]/),
    expect.stringMatching(/roadViewWorker[-.]/),
  ]);
  expect(page.workers()).toHaveLength(1);
  expect(Object.fromEntries(textures)).toEqual({
    "asphalt.webp": 200,
    "paving.webp": 200,
    "concrete.webp": 200,
  });
  expect(last.player.y - drawnTerrainAt(last.player)).toBeCloseTo(0.15, 4);
  expect(last.car.y - drawnTerrainAt(last.car)).toBeCloseTo(0.03, 4);
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  const path = process.env.ROADS_SCREENSHOT ?? info.outputPath("roads2_junction.png");
  const png = await page
    .locator("canvas")
    .screenshot({ path, animations: "disabled", scale: "css" });
  await info.attach("Turnerstraße and Reiherweg", { body: png, contentType: "image/png" });
  const [asphalt = 0, paving = 0, kerb = 0] = await pixelRatios(page, png, [
    { colour: "asphalt", left: 550, top: 460, width: 50, height: 45 },
    // In the sun: farther down a tree shades it as dark as the carriageway.
    { colour: "paving", left: 690, top: 395, width: 25, height: 45 },
    { colour: "kerb", left: 709, top: 497, width: 3, height: 6 },
  ]);
  expect(asphalt, "asphalt in the carriageway").toBeGreaterThanOrEqual(0.95);
  expect(paving, "paving on the sidewalk").toBeGreaterThanOrEqual(0.95);
  expect(kerb, "stone edge at the kerb").toBeGreaterThanOrEqual(0.8);
});

test("REQ-017 the drawn walker stays on the kerb and the road between two steps", async ({
  page,
}, info) => {
  // Running from the sidewalk across Turnerstraße: down one kerb and up the other. Each frame
  // is drawn half a tick after the last step, so the figure stands between two steps.
  const { trace } = await runScene(page, info, {
    mode: "walk",
    player: { x: -88, z: -91, heading: 0.5 },
    ticks: 150,
    frameRest: 0.5,
    inputs: [
      { atTick: 0, type: "down", code: "ShiftLeft" },
      { atTick: 0, type: "down", code: "KeyW" },
    ],
  });
  const steps = trace.slice(1);
  const kerbs = steps.filter(
    ({ player }, k) => Math.abs(contactAt(player) - contactAt(trace[k]?.player ?? player)) > 0.05,
  );
  expect(kerbs.length, "ticks that step down or up a kerb").toBeGreaterThanOrEqual(2);
  // The drawn height is sampled again at the drawn place, independent of the steps around it.
  const floating = steps.filter(
    ({ drawnPlayer }) => Math.abs(drawnPlayer.y - contactAt(drawnPlayer)) > 0.001,
  );
  expect(floating, "drawn walker off the road mesh by more than 1 mm").toEqual([]);
});
