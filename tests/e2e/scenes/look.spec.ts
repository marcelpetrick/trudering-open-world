// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-023 look (D-023): three fixed views on the high quality, compared with reference
// images, plus colour probes for the sky, the fog and the facade windows.
import { existsSync } from "node:fs";
import { expect, test, type Locator, type Page, type TestInfo } from "../helpers/test";
import { captureSceneFailure, runScene } from "../helpers/scene";
import { pixelRatios } from "../helpers/scenePixels";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

interface Camera {
  eye: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
}

/** The start view, a school facade under the sky, and a roof view 40 m above the school. */
const VIEWS: Record<"start" | "facade" | "roofs", Camera> = {
  start: {
    eye: { x: -75.78, y: 17.02, z: -95.08 },
    target: { x: -80.02, y: 14.96, z: -91.37 },
  },
  facade: { eye: { x: -60, y: 20, z: -60 }, target: { x: 200, y: 60, z: 200 } },
  roofs: { eye: { x: -150, y: 55, z: -150 }, target: { x: 0, y: 5, z: 0 } },
};
const CAPTURE = { animations: "disabled", scale: "css" } as const;

async function frame(page: Page, view: { camera: Camera; fogDensity?: number }) {
  await page.evaluate(async (next) => {
    const capture = window.__game?.capture;
    if (!capture) throw new Error("Missing scene capture hook.");
    await capture.frame(next);
  }, view);
}

async function compare(canvas: Locator, info: TestInfo, name: string) {
  const filename = `look-${name}.png`;
  if (info.config.updateSnapshots !== "all") {
    expect(
      existsSync(info.snapshotPath(filename, { kind: "screenshot" })),
      "Create the golden explicitly with --update-snapshots=all",
    ).toBe(true);
  }
  await expect(canvas).toHaveScreenshot(filename, { ...CAPTURE, maxDiffPixelRatio: 0.01 });
}

/** Mean absolute channel difference of two PNGs in each of the given rows bands. */
async function bandDifference(page: Page, a: Buffer, b: Buffer, bands: [number, number][]) {
  return page.evaluate(
    async ({ first, second, rows }) => {
      async function pixels(base64: string) {
        const image = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${base64}`)).blob(),
        );
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Missing 2D context for screenshot probes.");
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      }
      const [x, y] = [await pixels(first), await pixels(second)];
      return rows.map(([top, bottom]) => {
        let sum = 0;
        for (let offset = top * x.width * 4; offset < bottom * x.width * 4; offset++) {
          if (offset % 4 !== 3) sum += Math.abs((x.data[offset] ?? 0) - (y.data[offset] ?? 0));
        }
        return sum / ((bottom - top) * x.width * 3);
      });
    },
    { first: a.toString("base64"), second: b.toString("base64"), rows: bands },
  );
}

test("REQ-023 shows sky, fog, facade windows and textured ground on high", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await runScene(
    page,
    info,
    { mode: "fly", returnTo: "walk", ticks: 1, inputs: [], camera: VIEWS.start },
    // D-025: the furnished hatchback raised this overhead view to 160 calls, the thirteen tree
    // types (REQ-040) to 188; the limit is the measured value plus 10 % (docs/perf.md). The
    // Markgrafenschule area raised it to 2,070,425 triangles (REQ-049), the far building level
    // (tech.md B36) lowered it to 1,413,171.
    { calls: 207, triangles: 1_554_489 },
    "&quality=high",
  );
  expect(
    await page.evaluate(
      () => (window as unknown as { __look: { quality: string } }).__look.quality,
    ),
  ).toBe("high");
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  const canvas = page.locator("canvas");

  await frame(page, { camera: VIEWS.start });
  await compare(canvas, info, "start");

  await frame(page, { camera: VIEWS.facade });
  const facade = await canvas.screenshot(CAPTURE);
  await info.attach("facade", { body: facade, contentType: "image/png" });
  const [sky = 0, flat = 1, glass = 0, plaster = 0] = await pixelRatios(page, facade, [
    // The row ends at 290 px: the chestnut crown at the school yard fills the top right (REQ-040).
    { colour: "sky", left: 40, top: 0, width: 250, height: 1 },
    { colour: "flatSky", left: 40, top: 0, width: 250, height: 1 },
    { colour: "glass", left: 380, top: 430, width: 560, height: 40 },
    { colour: "plaster", left: 380, top: 330, width: 560, height: 80 },
  ]);
  console.log(
    `Look pixel fractions: sky ${sky.toFixed(3)}, flat sky ${flat.toFixed(3)}, glass ${glass.toFixed(3)}, plaster ${plaster.toFixed(3)}`,
  );
  // Clear clouds stand in the row as well (REQ-075): 0.896 of it is blue.
  expect(sky, "a blue sky row").toBeGreaterThanOrEqual(0.8);
  expect(sky, "with a cloud").toBeLessThan(0.97);
  expect(flat, "the sky row is not the flat low-quality colour").toBe(0);
  expect(glass, "window panes on the facade").toBeGreaterThanOrEqual(0.08);
  expect(plaster, "plaster around the windows").toBeGreaterThanOrEqual(0.6);
  await compare(canvas, info, "facade");

  await frame(page, { camera: VIEWS.roofs, fogDensity: 0 });
  const clear = await canvas.screenshot(CAPTURE);
  await frame(page, { camera: VIEWS.roofs });
  const misty = await canvas.screenshot(CAPTURE);
  await info.attach("roofs", { body: misty, contentType: "image/png" });
  // Rows near the horizon are 300 m and more away, the bottom rows about 60 m.
  const [far = 0, near = 0] = await bandDifference(page, clear, misty, [
    [120, 200],
    [460, 540],
  ]);
  console.log(`Fog difference: far ${far.toFixed(1)}, near ${near.toFixed(1)}`);
  expect(far, "fog changes distant pixels").toBeGreaterThan(8);
  expect(far, "more fog far away than near").toBeGreaterThan(2 * near);
  await compare(canvas, info, "roofs");
});
