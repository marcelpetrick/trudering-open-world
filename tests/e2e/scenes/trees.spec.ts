// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-040: needle trees stand in the gardens near the start, not only in the forest.
import { existsSync } from "node:fs";
import { expect, test } from "../helpers/test";
import { MAX_CALLS, MAX_TRIANGLES } from "../helpers/budget";
import { captureSceneFailure, runScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** Surveyed trees of the shipped world, seen from the south-east: [x, z, height]. */
const TREES = {
  "blue-spruce": [-8.5, -8.1, 11.31],
  // The next tree stands 11 m away, and no tree or house stands between the fir and the camera.
  fir: [-181.3, -512.5, 15.16],
  thuja: [-192.7, -22.3, 5.78],
} as const;

function viewOf([x, z, height]: readonly [number, number, number]) {
  const ground = 12;
  const distance = 1.25 * height;
  return {
    eye: { x: x + 0.8 * distance, y: ground + 0.7 * height, z: z + 0.6 * distance },
    target: { x, y: ground + 0.45 * height, z },
  };
}

test("REQ-040 needle trees of different shapes stand in the gardens", async ({ page }, info) => {
  test.setTimeout(240_000);
  await runScene(
    page,
    info,
    { mode: "fly", returnTo: "walk", ticks: 1, inputs: [], camera: viewOf(TREES["blue-spruce"]) },
    { calls: MAX_CALLS, triangles: MAX_TRIANGLES },
    "&quality=high",
  );
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  for (const [name, tree] of Object.entries(TREES)) {
    await page.evaluate(async (camera) => {
      const capture = window.__game?.capture;
      if (!capture) throw new Error("Missing scene capture hook.");
      await capture.frame({ camera });
    }, viewOf(tree));
    const filename = `tree-${name}.png`;
    if (info.config.updateSnapshots !== "all") {
      expect(
        existsSync(info.snapshotPath(filename, { kind: "screenshot" })),
        "Create the golden explicitly with --update-snapshots=all",
      ).toBe(true);
    }
    await expect(page.locator("canvas")).toHaveScreenshot(filename, {
      animations: "disabled",
      scale: "css",
      maxDiffPixelRatio: 0.01,
    });
  }
});
