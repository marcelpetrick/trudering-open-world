// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-001: the built page loads, renders the scene and logs no console errors.
import { expect, test, type Page } from "@playwright/test";
import { MAX_CALLS, MAX_TRIANGLES } from "./helpers/budget";

/** Draw calls and triangles per frame (plan budget for the start view and for driving). */

interface Sample {
  mode: string;
  calls: number;
  triangles: number;
  staticShadowUpdates: number;
}

/** Records the renderer statistics of every animation frame, from the first frame on. */
async function recordFrames(page: Page) {
  await page.addInitScript(() => {
    const samples: Sample[] = [];
    Object.defineProperty(window, "__samples", { value: samples });
    const sample = () => {
      const game = window.__game;
      if (game) {
        const { calls, triangles } = game.render;
        samples.push({
          mode: game.mode,
          calls,
          triangles,
          staticShadowUpdates: game.staticShadowUpdates,
        });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  return () => page.evaluate(() => [...(window as unknown as { __samples: Sample[] }).__samples]);
}

/**
 * Samples taken while driving. A sample shows the statistics of the frame before it, so a
 * sample counts only if the one before it was taken in the car too.
 */
function drivingFrames(samples: Sample[]) {
  return samples.filter(({ mode }, index) => mode === "car" && samples[index - 1]?.mode === "car");
}

function peak(samples: Sample[]) {
  return {
    calls: Math.max(...samples.map(({ calls }) => calls)),
    triangles: Math.max(...samples.map(({ triangles }) => triangles)),
  };
}

test("the Turnerschule preview loads the world and reports ready", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const withRoads = await page.evaluate(() => window.__game?.startRender);
  expect(withRoads).toEqual({ calls: expect.any(Number), triangles: expect.any(Number) });

  if (!withRoads) throw new Error("Missing renderer statistics");
  const render = withRoads;
  expect(render.triangles).toBeGreaterThan(0);
  expect(render.triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
  expect(render.calls).toBeGreaterThan(0);
  expect(render.calls).toBeLessThanOrEqual(MAX_CALLS);

  await expect(page.locator("#version")).toHaveText(/^v\d+\.\d+\.\d+$/);
  await expect(page.locator("#credit")).toContainText("Bayerische Vermessungsverwaltung");
  const screenshot = await page.screenshot({ path: testInfo.outputPath("scene.png") });
  await testInfo.attach("scene", { body: screenshot, contentType: "image/png" });
  expect(errors).toEqual([]);

  await page.route("**/world/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { files: Record<string, unknown> };
    delete manifest.files.roads;
    await route.fulfill({ response, json: manifest });
  });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const withoutRoads = await page.evaluate(() => window.__game?.startRender);
  if (!withoutRoads) throw new Error("Missing start-view render statistics");
  const calls = withRoads.calls - withoutRoads.calls;
  const triangles = withRoads.triangles - withoutRoads.triangles;
  console.log(
    `Start view without roads: ${withoutRoads.calls} calls, ${withoutRoads.triangles} triangles. With roads: ${withRoads.calls} calls, ${withRoads.triangles} triangles.`,
  );
  expect(calls).toBeGreaterThan(0);
  expect(calls).toBeLessThanOrEqual(6);
  expect(triangles).toBeGreaterThan(0);
  expect(triangles).toBeLessThanOrEqual(250_000);
  expect(errors).toEqual([]);
});

test("high-quality frames stay within the budget at start and while driving", async ({ page }) => {
  test.setTimeout(180_000);
  const samples = await recordFrames(page);
  await page.goto("./?quality=high");
  // A cold CI runner can take more than 30 s to load the world in high quality (D-026).
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
  expect(
    await page.evaluate(
      () => (window as unknown as { __look: { quality: string } }).__look.quality,
    ),
  ).toBe("high");
  const start = await samples();
  console.log(`Start frames: ${JSON.stringify(peak(start))}`);
  expect(peak(start).calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(peak(start).triangles).toBeLessThanOrEqual(MAX_TRIANGLES);

  await page.keyboard.press("KeyF");
  await expect.poll(() => page.evaluate(() => window.__game?.mode)).toBe("car");
  await page.keyboard.down("KeyW");
  try {
    // Every driving frame redraws the car's shadow.
    await page.waitForTimeout(2000);
    await expect
      .poll(async () => drivingFrames(await samples()).length, { timeout: 20_000 })
      .toBeGreaterThan(1);
    const driving = drivingFrames(await samples());
    console.log(`2 s of driving: ${driving.length} samples, ${JSON.stringify(peak(driving))}`);
    expect(driving.length).toBeGreaterThan(1);
    expect(peak(driving).calls).toBeLessThanOrEqual(MAX_CALLS);
    expect(peak(driving).triangles).toBeLessThanOrEqual(MAX_TRIANGLES);

    // Keep driving until the static shadows were redrawn at least once, then check again.
    const entered = driving[0]?.staticShadowUpdates ?? 0;
    await expect
      .poll(async () => (await samples()).at(-1)?.staticShadowUpdates, { timeout: 20_000 })
      .toBeGreaterThan(entered);
  } finally {
    await page.keyboard.up("KeyW");
  }
  const driving = drivingFrames(await samples());
  console.log(
    `Drive with a static shadow update: ${driving.length} samples, ${JSON.stringify(peak(driving))}`,
  );
  expect(peak(driving).calls).toBeLessThanOrEqual(MAX_CALLS);
  expect(peak(driving).triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
});
