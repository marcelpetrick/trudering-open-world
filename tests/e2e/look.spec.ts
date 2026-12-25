// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-001 look (D-023): high quality loads with sky and streamed ground tiles,
// stays within the draw-call and triangle budget, and logs no console errors.
import { expect, test } from "./helpers/test";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";

interface Sample {
  calls: number;
  triangles: number;
}

test("high quality shows the sky look within the start-view budget", async ({ page }) => {
  // Software WebGL draws a high-quality frame in seconds; give it time.
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const samples: Sample[] = [];
    Object.defineProperty(window, "__samples", { value: samples });
    const sample = () => {
      if (window.__game) samples.push(window.__game.render);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });

  await page.goto("./?quality=high");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
  const look = () =>
    page.evaluate(() => {
      const state = (window as unknown as { __look: { quality: string; tiles: string[] } }).__look;
      return { quality: state.quality, tiles: [...state.tiles] };
    });
  expect((await look()).quality).toBe("high");
  // The spawn lies in ground tile 6_3 (REQ-069); it streams in after the first frames.
  await expect
    .poll(async () => (await look()).tiles, { timeout: 60_000 })
    .toContainEqual(expect.stringMatching(/^ground\/6_3\.webp\?v=[0-9a-f]{8}$/));

  const samples = await page.evaluate(() =>
    [...(window as unknown as { __samples: Sample[] }).__samples].filter(({ calls }) => calls > 0),
  );
  const calls = Math.max(...samples.map((sample) => sample.calls));
  const triangles = Math.max(...samples.map((sample) => sample.triangles));
  console.log(`High quality start frames: ${calls} draw calls, ${triangles} triangles`);
  expect(samples.length).toBeGreaterThan(0);
  expect(calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  expect(errors).toEqual([]);
});

test("low quality is the default on a software renderer and draws straight to the screen", async ({
  page,
}) => {
  const files: string[] = [];
  page.on("request", (request) => files.push(new URL(request.url()).pathname));
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const quality = await page.evaluate(
    () => (window as unknown as { __look: { quality: string } }).__look.quality,
  );
  expect(quality).toBe("low");
  // The ground textures lie directly in /textures/. The houses load their colours, but no relief.
  expect(files.filter((file) => /^\/textures\/[^/]+$/.test(file))).toEqual([]);
  await expect
    .poll(() => files.filter((file) => file.startsWith("/textures/houses/")).sort())
    .toEqual([
      "/textures/houses/brick.webp",
      "/textures/houses/clinker.webp",
      "/textures/houses/plaster-rough.webp",
      "/textures/houses/plaster-smooth.webp",
      "/textures/houses/plinth.webp",
      "/textures/houses/roof-tiles.webp",
      "/textures/houses/wood.webp",
    ]);
  expect(files).not.toContain("/world/turnerschule/landclass.png");
});

test("falls back to low when the GPU cannot render the sky environment", async ({ page }) => {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the proxy calls it with its own receiver
    gl.getExtension = new Proxy(gl.getExtension, {
      apply(getExtension, context: WebGL2RenderingContext, args: [string]) {
        return args[0] === "EXT_color_buffer_float"
          ? null
          : (Reflect.apply(getExtension, context, args) as object | null);
      },
    });
  });
  await page.goto("./?quality=high");
  const quality = await page.waitForFunction(
    () => (window as unknown as { __look?: { quality: string } }).__look?.quality,
    null,
    { timeout: 25_000 },
  );
  expect(await quality.jsonValue()).toBe("low");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
});
