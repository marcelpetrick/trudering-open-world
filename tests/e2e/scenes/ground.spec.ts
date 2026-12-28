// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the ground beside the houses is made of lawn, gravel and paving, not of a pale photo.
import { expect, test, type Page } from "../helpers/test";
import { captureSceneFailure, runScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

/** The shares of pale and of green pixels in a part of the picture. */
async function groundShares(page: Page, png: Buffer) {
  return page.evaluate(async (base64) => {
    const [left, top, width, height] = [0, 330, 960, 210];
    const image = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${base64}`)).blob(),
    );
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
    if (!context) throw new Error("Missing 2D context for the screenshot.");
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(left, top, width, height);
    let [pale, green] = [0, 0];
    for (let at = 0; at < data.length; at += 4) {
      const [r = 0, g = 0, b = 0] = data.subarray(at, at + 3);
      if (0.2126 * r + 0.7152 * g + 0.0722 * b > 190) pale++;
      if (g > r + 4 && g > b + 20) green++;
    }
    return { pale: pale / (width * height), green: green / (width * height) };
  }, png.toString("base64"));
}

test("REQ-079 shows a green lawn without white patches between the houses", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const camera = {
    eye: { x: -192, y: 17.2, z: 72 },
    target: { x: -199.2, y: 15.2, z: 79 },
  };
  await runScene(
    page,
    info,
    { mode: "fly", returnTo: "walk", ticks: 1, inputs: [], camera },
    { calls: 225, triangles: 2_500_000 },
    "&quality=high",
  );
  await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
  await page.evaluate((view) => window.__game?.capture?.frame({ camera: view }), camera);
  const picture = await page.locator("canvas").screenshot({ animations: "disabled", scale: "css" });
  await info.attach("lawn between the houses", { body: picture, contentType: "image/png" });
  const { pale, green } = await groundShares(page, picture);
  console.log(`Ground: pale ${pale.toFixed(3)}, green ${green.toFixed(3)}`);
  // With the photo as the ground, 6 % of the pixels were pale and 10 % were green here.
  expect(pale, "white patches").toBeLessThan(0.02);
  expect(green, "lawn").toBeGreaterThan(0.6);
});
