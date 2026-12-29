// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { parseRoadGraph } from "../../src/npc/graph";
import {
  START_JS_LIMIT,
  budgetFailures,
  codeBytes,
  fileBytes,
  laterFailures,
  type Budget,
} from "./metrics.ts";
import { installMeter, playScene } from "./pageDriver.ts";
import { scenePoses } from "./route.ts";
import { SCENES } from "./scenes.ts";
import { TRIANGLE_LIMITS } from "./triangleLimits.ts";

const baselinePath = new URL("baseline.json", import.meta.url);

test("built game stays within the start-view and download budgets", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("./?quality=low&volume=0");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90_000 });
  // The same second submitted frame that the production smoke test reads.
  const start = await page.evaluate(() => window.__game?.startRender);
  if (!start) throw new Error("Missing start-view render statistics");

  const code = codeBytes("dist");
  const actual = {
    ...start,
    jsBytes: code.start,
    worldBytes: fileBytes("web/public/world"),
  };
  for (const value of Object.values(actual)) expect(value).toBeGreaterThan(0);
  console.log("Performance budget", actual, "code that loads later", code.later);
  expect(laterFailures(code.later), "A part that loads later is too big, see docs/perf.md").toEqual(
    [],
  );
  expect(
    code.start,
    "The start code is too big: load the new part with import(), or see docs/perf.md.",
  ).toBeLessThanOrEqual(START_JS_LIMIT);
  if (process.env.BENCH_UPDATE === "1") {
    writeFileSync(baselinePath, `${JSON.stringify(actual, null, 2)}\n`);
    return;
  }
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as Budget;
  expect(
    budgetFailures(actual, baseline),
    "Performance budget exceeded. Run npm run bench -- --update-baseline to accept the growth on purpose, and record why in docs/perf.md.",
  ).toEqual([]);
});

for (const [name, limit] of Object.entries(TRIANGLE_LIMITS)) {
  test(`the scene "${name}" stays within its triangle limit (REQ-073)`, async ({ page }) => {
    test.setTimeout(420_000);
    const found = SCENES.find((scene) => scene.name === name);
    if (!found) throw new Error(`No scene ${name}`);
    const scene = { ...found, frames: limit.frames };
    const graph = parseRoadGraph(
      JSON.parse(readFileSync("web/public/world/turnerschule/roadgraph.json", "utf8")),
    );
    await page.addInitScript((entries) => {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }, scene.storage ?? {});
    await page.addInitScript(installMeter);
    await page.goto("./?npc=1&quality=high&volume=0&teleport&profile", { timeout: 180_000 });
    await page.waitForFunction(() => window.__game?.profile !== undefined, null, {
      timeout: 180_000,
    });
    // The page does all its work, but nothing is drawn, so this needs no graphics card.
    const { rows, quality } = await page.evaluate(playScene, {
      ...{ scene, poses: scenePoses(graph, scene), warmup: 60, gpu: false },
    });
    expect(quality).toBe("high");
    expect(rows).toHaveLength(scene.frames);
    const last = rows.slice(-60);
    const mean = Math.round(last.reduce((sum, row) => sum + row.triangles, 0) / last.length);
    console.log("Triangles per picture", name, mean);
    expect(mean).toBeGreaterThan(100_000);
    expect(
      mean,
      "More triangles than the limit. See docs/perf.md before you raise tests/perf/triangleLimits.ts.",
    ).toBeLessThanOrEqual(limit.triangles);
  });
}
