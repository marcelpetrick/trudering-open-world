// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "@playwright/test";
import { captureSceneFailure, openScene } from "../helpers/scene";

test.afterEach(({ page }, info) => captureSceneFailure(page, info));

test("REQ-005 exposes the manual clock and rejects invalid timelines", async ({ page }) => {
  await openScene(page);
  expect(await page.evaluate(() => typeof window.__game?.runScene)).toBe("function");
  const validation = await page.evaluate(async () => {
    const run = window.__game?.runScene;
    if (!run) throw new Error("Missing scene-test hook.");
    const spec = { mode: "walk", hz: 60, seed: 1, ticks: 1, inputs: [] } as const;
    const invalid: SceneSpec[] = [
      { ...spec, ticks: 0 },
      { ...spec, ticks: 301 },
      { ...spec, ticks: 1.5 },
      { ...spec, seed: NaN },
      { ...spec, inputs: [{ atTick: 1, code: "KeyW", type: "down" }] },
      { ...spec, inputs: [{ atTick: -1, code: "KeyW", type: "up" }] },
    ];
    return Promise.all(
      invalid.map(async (candidate) => {
        try {
          await run(candidate);
          return "accepted";
        } catch (error) {
          return error instanceof RangeError ? error.message : String(error);
        }
      }),
    );
  });
  expect(validation).toEqual([
    "A scene needs 1–300 ticks at 60 Hz.",
    "A scene needs 1–300 ticks at 60 Hz.",
    "A scene needs 1–300 ticks at 60 Hz.",
    "A scene needs an integer seed.",
    "Scene input is outside the tick range.",
    "Scene input is outside the tick range.",
  ]);
});
