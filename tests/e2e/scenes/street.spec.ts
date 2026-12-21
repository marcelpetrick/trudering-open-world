// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { captureSceneFailure, runScene } from "../helpers/scene";
import { pixelRatios } from "../helpers/scenePixels";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

test("REQ-001 and REQ-006 shows the parked red car on Turnerstraße", async ({ page }, info) => {
  const { first, last } = await runScene(
    page,
    info,
    {
      mode: "car",
      ticks: 1,
      inputs: [],
      screenshotCamera: {
        eye: { x: -78.3, y: 15.1, z: -92.3 },
        target: { x: -83.16, y: 14.15, z: -88.89 },
      },
    },
    // D-025: the furnished hatchback raised this close-up to 180 calls, the thirteen tree
    // types (REQ-040) to 208; the limit is the measured value plus 10 % (docs/perf.md).
    // The house trim raised the close-up to 1,535,646 triangles (REQ-033 and REQ-034), the
    // Markgrafenschule area to 2,119,539 (REQ-049). The far building level (tech.md B36)
    // lowered it to 1,463,674.
    { calls: 229, triangles: 1_610_042 },
  );
  expect(last.car).toEqual(first.car);
  expect(last.car.speed).toBe(0);
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  const canvas = page.locator("canvas");
  const capture = { animations: "disabled", scale: "css" } as const;
  const png = await canvas.screenshot(capture);
  await info.attach("street", { body: png, contentType: "image/png" });
  const [sky = 0, asphalt = 0, car = 0] = await pixelRatios(page, png, [
    // Right of the lamp: a street tree moved off the asphalt (REQ-037) fills the old spot.
    { colour: "sky", left: 640, top: 8, width: 70, height: 28 },
    // Left of the car: a tree shadow covers the lane right of it (REQ-040).
    { colour: "asphalt", left: 300, top: 345, width: 35, height: 25 },
    { colour: "car", left: 380, top: 194, width: 200, height: 165 },
  ]);
  console.log(
    `Street pixel fractions: sky ${sky.toFixed(3)}, asphalt ${asphalt.toFixed(3)}, car ${car.toFixed(3)}`,
  );
  expect(sky, "blue sky").toBeGreaterThanOrEqual(0.8);
  expect(asphalt, "visible asphalt").toBeGreaterThanOrEqual(0.95);
  expect(car, "red car in the centre").toBeGreaterThanOrEqual(0.02);
  const filename = "street.png";
  if (info.config.updateSnapshots !== "all") {
    expect(
      existsSync(info.snapshotPath(filename, { kind: "screenshot" })),
      "Create the golden explicitly with --update-snapshots=all",
    ).toBe(true);
  }
  await expect(canvas).toHaveScreenshot(filename, {
    ...capture,
    threshold: 0.15,
    maxDiffPixelRatio: 0.002,
  });
});
