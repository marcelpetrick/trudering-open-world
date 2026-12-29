// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: at night some windows of a house are lit and some are dark, and they are the same ones from
// near and from across the street.
import { expect, test, type Page } from "../helpers/test";
import { captureSceneFailure, runScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** The house of the reference picture houses-street-front, from its garden and from across the street. */
const NEAR = { eye: { x: -86, y: 16, z: -94 }, target: { x: -92.72, y: 16.3, z: -96.81 } };
const ACROSS = { eye: { x: -80, y: 15.6, z: -84 }, target: { x: -100, y: 15.9, z: -104 } };

type Place = readonly [left: number, top: number, width: number, height: number];

/** The mean red, green and blue (0 to 255) of places in the picture of this camera. */
async function colours(page: Page, camera: typeof NEAR, places: readonly Place[]) {
  await page.evaluate((view) => window.__game?.capture?.frame({ camera: view }), camera);
  const png = await page.locator("canvas").screenshot({ animations: "disabled", scale: "css" });
  await test.info().attach("night", { body: png, contentType: "image/png" });
  return page.evaluate(
    async ({ base64, places }) => {
      const answer = await fetch(`data:image/png;base64,${base64}`);
      const image = await createImageBitmap(await answer.blob());
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      if (!context) throw new Error("no 2D context");
      context.drawImage(image, 0, 0);
      return places.map((place) => {
        const { data } = context.getImageData(...(place as [number, number, number, number]));
        const mean = (channel: number) =>
          data.reduce((sum, value, i) => sum + (i % 4 === channel ? value : 0), 0) /
          (data.length / 4);
        return { red: mean(0), blue: mean(2) };
      });
    },
    { base64: png.toString("base64"), places },
  );
}

test("REQ-075 the same windows of a house are lit from near and from far", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  await runScene(
    page,
    info,
    { mode: "fly", returnTo: "walk", ticks: 1, inputs: [], camera: NEAR },
    { calls: 225, triangles: 2_500_000 },
    "&quality=high&time=night",
  );
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  // Upstairs: the left window, the middle one and the right one.
  const near = await colours(page, NEAR, [
    [292, 145, 20, 60],
    [454, 130, 22, 70],
    [646, 115, 24, 75],
  ]);
  const far = await colours(page, ACROSS, [
    [393, 197, 9, 28],
    [470, 198, 10, 28],
    [543, 198, 10, 28],
  ]);
  console.log(`The windows upstairs: ${JSON.stringify({ near, far })}`);
  for (const [left, middle, right] of [near, far]) {
    expect(left?.red).toBeLessThan(80);
    for (const lit of [middle, right]) {
      expect(lit?.red).toBeGreaterThan(170);
      // The light of a warm lamp.
      expect(lit?.red).toBeGreaterThan((lit?.blue ?? 255) + 60);
    }
  }
});
