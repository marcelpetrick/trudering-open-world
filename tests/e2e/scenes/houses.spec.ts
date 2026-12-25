// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from "../helpers/test";
import { captureSceneFailure, openScene, runScene } from "../helpers/scene";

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

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The share of pixels whose brightness is more than 30 levels away from the median of the area. */
async function outlierShare(page: Page, png: Buffer, rect: Rect) {
  return page.evaluate(
    async ({ base64, left, top, width, height }) => {
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${base64}`)).blob(),
      );
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      if (!context) throw new Error("Missing 2D context for the screenshot.");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(left, top, width, height);
      const levels = Array.from({ length: width * height }, (_, pixel) =>
        [0, 1, 2].reduce((sum, channel) => sum + (data[pixel * 4 + channel] ?? 0) / 3, 0),
      );
      const median = levels.toSorted((a, b) => a - b)[levels.length >> 1] ?? 0;
      return levels.filter((level) => Math.abs(level - median) > 30).length / levels.length;
    },
    { base64: png.toString("base64"), ...rect },
  );
}

test("REQ-033 keeps the wall beside balcony windows free of black dots (A-55)", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  // 5 m in front of a rendered block with balconies. A rounding error in the shader once drew
  // shutters of double strength here, as black and white noise.
  const camera = {
    eye: { x: -166.42600000000002, y: 15.01, z: -98.174 },
    target: { x: -147.4, y: 15.39, z: -90.3 },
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
  await info.attach("balcony house", { body: picture, contentType: "image/png" });
  const wall = { left: 742, top: 210, width: 50, height: 240 };
  const outliers = await outlierShare(page, picture, wall);
  console.log(`Pixels that stand out from the wall: ${(outliers * 100).toFixed(2)} %`);
  expect(outliers, "dots on the wall").toBeLessThan(0.005);
});

test("REQ-033 draws a finish without its image and stays within 16 texture units (A-55)", async ({
  page,
  missing,
}) => {
  test.setTimeout(240_000);
  missing.push("The house picture brick");
  const texts: string[] = [];
  page.on("console", (message) => texts.push(message.text()));
  await page.route("**/textures/houses/brick.webp", (route) => route.abort());
  // Keeps the linked programs, to count the texture units of each.
  await page.addInitScript(() => {
    const programs: WebGLProgram[] = [];
    Object.defineProperty(window, "__programs", { value: programs });
    const gl = WebGL2RenderingContext.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the proxy calls it with its own receiver
    gl.linkProgram = new Proxy(gl.linkProgram, {
      apply(link, context: WebGL2RenderingContext, args: [WebGLProgram]) {
        programs.push(args[0]);
        Reflect.apply(link, context, args);
      },
    });
  });
  await openScene(page, "&quality=high");
  const camera = VIEWS["brick-and-plaster"];
  await page.evaluate(
    (view) =>
      window.__game?.runScene?.({
        mode: "fly",
        returnTo: "walk",
        ticks: 1,
        inputs: [],
        hz: 60,
        seed: 1,
        camera: view,
        screenshotCamera: view,
      }),
    camera,
  );
  await page.evaluate((view) => window.__game?.capture?.frame({ camera: view }), camera);
  expect(texts.filter((text) => text.startsWith("House texture"))).toEqual([
    "House texture brick is missing; its finish stays drawn.",
  ]);
  const { errors, units, ready } = await page.evaluate(() => {
    const gl = document.querySelector("canvas")?.getContext("webgl2");
    if (!gl) throw new Error("Missing WebGL 2 context.");
    const { __programs: programs } = window as unknown as { __programs: WebGLProgram[] };
    const samplers: number[] = [
      gl.SAMPLER_2D,
      gl.SAMPLER_CUBE,
      gl.SAMPLER_3D,
      gl.SAMPLER_2D_ARRAY,
      gl.SAMPLER_2D_SHADOW,
      gl.SAMPLER_2D_ARRAY_SHADOW,
      gl.SAMPLER_CUBE_SHADOW,
    ];
    const houses = programs.filter((program) => gl.getUniformLocation(program, "lookWallColours"));
    const count = (program: WebGLProgram) =>
      Array.from({ length: Number(gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)) }, (_, i) =>
        gl.getActiveUniform(program, i),
      ).reduce((sum, info) => sum + (info && samplers.includes(info.type) ? info.size : 0), 0);
    const facade = houses.find((program) => gl.getAttribLocation(program, "lookDoor") >= 0);
    if (!facade) throw new Error("Missing facade program.");
    return {
      errors: window.__game?.graphics?.errors,
      units: houses.map(count),
      ready: [0, 1, 2, 3, 4, 5].map(
        (layer) =>
          gl.getUniform(
            facade,
            gl.getUniformLocation(facade, `lookWallReady[${layer}]`) as WebGLUniformLocation,
          ) as number,
      ),
    };
  });
  console.log(`Texture units of the house materials: ${units.join(", ")}`);
  expect(errors).toEqual([]);
  expect(units.length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...units)).toBeLessThanOrEqual(16);
  // plaster-smooth, plaster-rough, brick, clinker, wood, plinth
  expect(ready).toEqual([1, 1, 0, 1, 1, 1]);
});

test("REQ-033 draws no scraps of windows above the top storey (A-60)", async ({ page }, info) => {
  test.setTimeout(240_000);
  // The long wall of a school with three storeys and 1.5 m of plain wall above them. A rounding
  // error in the shader once drew a fourth row of windows here, as black and white noise.
  const camera = {
    eye: { x: -1442, y: 23.6, z: 397.7 },
    target: { x: -1434.2, y: 23.6, z: 406.8 },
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
  await info.attach("top storey", { body: picture, contentType: "image/png" });
  const wall = { left: 10, top: 236, width: 920, height: 48 };
  const outliers = await outlierShare(page, picture, wall);
  console.log(`Pixels that stand out above the top storey: ${(outliers * 100).toFixed(2)} %`);
  expect(outliers, "window scraps above the top storey").toBeLessThan(0.005);
});

test("REQ-033 draws a lifted door above the ground on a slope (A-60)", async ({ page }, info) => {
  test.setTimeout(240_000);
  // A white house with a dark door 5 m in front of the camera. The ground at the door lies 2.55 m
  // above the floor of the house, so without its lift the whole door is below the ground.
  const camera = {
    eye: { x: 33.23, y: 14.05, z: -260.91 },
    target: { x: 30.51, y: 13.75, z: -256.71 },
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
  await info.attach("lifted door", { body: picture, contentType: "image/png" });
  // The door leaf fills a third of this piece of wall, from its lintel to its step.
  const wall = { left: 330, top: 170, width: 300, height: 200 };
  const outliers = await outlierShare(page, picture, wall);
  console.log(`Pixels of the lifted door: ${(outliers * 100).toFixed(2)} %`);
  expect(outliers, "door above the ground").toBeGreaterThan(0.25);
  expect(outliers, "wall beside the door").toBeLessThan(0.4);
});
