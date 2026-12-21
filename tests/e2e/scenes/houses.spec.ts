// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "@playwright/test";
import { captureSceneFailure, runScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

const VIEWS = {
  "street-front": { eye: { x: -86, y: 16, z: -94 }, target: { x: -92.72, y: 16.3, z: -96.81 } },
  "roof-close": { eye: { x: -91, y: 27, z: -112 }, target: { x: -96.5, y: 21.4, z: -101.7 } },
  "brick-and-plaster": { eye: { x: -98, y: 19, z: -83 }, target: { x: -104, y: 17, z: -94 } },
};

test("REQ-033 and REQ-034 show street doors, two wall finishes and roof trim", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await runScene(
    page,
    info,
    { mode: "fly", returnTo: "walk", ticks: 1, inputs: [], camera: VIEWS["street-front"] },
    { calls: 225, triangles: 2_500_000 },
    "&quality=high",
  );
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  for (const [view, camera] of Object.entries(VIEWS)) {
    await page.evaluate(async (camera) => {
      const capture = window.__game?.capture;
      if (!capture) throw new Error("Missing scene capture hook.");
      await capture.frame({ camera });
    }, camera);
    await expect(page.locator("canvas")).toHaveScreenshot(`houses-${view}.png`, {
      animations: "disabled",
      scale: "css",
      maxDiffPixelRatio: 0.01,
    });
  }
});
