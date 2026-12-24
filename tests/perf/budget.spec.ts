// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { budgetFailures, codeBytes, fileBytes, laterFailures, type Budget } from "./metrics.ts";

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
