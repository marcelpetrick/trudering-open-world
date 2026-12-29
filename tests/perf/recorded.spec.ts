// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: plays the recorded runs (recordedRuns.ts) and compares every number of the game with the
// stored texts. Start it with npm run recorded.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Browser } from "@playwright/test";
import { installMeter } from "./pageDriver.ts";
import { playRun } from "./recordedPage.ts";
import { EVERY, RUNS, type RecordedRun, type RunState } from "./recordedRuns.ts";
import { difference, textOf, type Still } from "./recordedText.ts";

const root = resolve(import.meta.dirname, "../..");
const wanted = process.env.RECORDED_RUNS?.split(",");
const writes = process.env.RECORDED_WRITE === "1";
const [STORED, NUMBERS, OTHER] = [
  resolve(root, "tests/perf/recorded"),
  // All numbers of the last run that was as stored: with them a difference names its value.
  resolve(root, "node_modules/.cache/recorded"),
  resolve(root, "test-results/recorded"),
];
/**
 * The low quality loads in half the time. The crowd is that of the high quality at the start, so all
 * numbers of the game are those of the high quality too, except that wild animals wake up nearer.
 */
const ADDRESS = "./?npc=1&people=500&cars=40&quality=low&volume=0&teleport&profile&seed=1";
const names = RUNS.map(({ name }) => name);
for (const name of wanted ?? []) {
  if (!names.includes(name)) throw new Error(`No run ${name}. The runs are: ${names.join(", ")}`);
}
const READY = { timeout: 120_000 };

/** Plays a run in a browser of its own. */
async function play(browser: Browser, baseURL: string | undefined, run: RecordedRun, per: 1 | 2) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 720 } });
  const errors: string[] = [];
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.addInitScript((entries) => {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }, run.storage ?? {});
    await page.addInitScript(installMeter);
    // Nothing is drawn, not even while the page loads.
    await page.addInitScript(() => {
      (window as unknown as { benchMeter: { drawing: boolean } }).benchMeter.drawing = false;
    });
    await page.goto(ADDRESS, READY);
    await page.waitForFunction(() => window.__game?.profile !== undefined, null, READY);
    const { stills, ms } = await page.evaluate(playRun, {
      ...{ steps: run.steps, events: run.events, per, every: EVERY },
    });
    expect(errors).toEqual([]);
    console.log(`${run.name}, ${per} in a picture: ${run.steps} steps in ${Math.round(ms)} ms`);
    return stills;
  } finally {
    await context.close();
  }
}

for (const run of RUNS.filter(({ name }) => !wanted || wanted.includes(name))) {
  for (const per of [1, 2] as const) {
    const name = `${run.name}-${per}`;
    test(`${name}: ${run.what}`, async ({ browser, baseURL }) => {
      const stills = await play(browser, baseURL, run, per);
      mkdirSync(OTHER, { recursive: true });
      writeFileSync(`${OTHER}/${name}.json`, JSON.stringify(stills));
      const states = stills.map(({ state }) => state as unknown as RunState);
      expect(run.did(states), `no longer true: ${run.what}`).toBe(true);
      const [stored, numbers] = [`${STORED}/${name}.tsv`, `${NUMBERS}/${name}.json`];
      const text = textOf(stills);
      if (writes) {
        mkdirSync(STORED, { recursive: true });
        writeFileSync(stored, text);
      } else {
        const kept = existsSync(numbers)
          ? (JSON.parse(readFileSync(numbers, "utf8")) as readonly Still[])
          : undefined;
        const other = difference(readFileSync(stored, "utf8"), stills, kept);
        if (other !== undefined) {
          writeFileSync(`${OTHER}/${name}.tsv`, text);
          throw new Error(`${name}, ${other}\nThe new text: test-results/recorded/${name}.tsv`);
        }
      }
      mkdirSync(NUMBERS, { recursive: true });
      writeFileSync(numbers, JSON.stringify(stills));
    });
  }
}

if (!wanted) {
  test("a key that comes two steps later makes another run", async ({ browser, baseURL }) => {
    const [walk] = RUNS as readonly [RecordedRun];
    // The numbers of walk-1, which has just been played.
    const stills = JSON.parse(readFileSync(`${NUMBERS}/walk-1.json`, "utf8")) as readonly Still[];
    const [key, ...others] = walk.events as [RecordedRun["events"][number]];
    const later = { ...walk, steps: 180, events: [{ ...key, at: key.at + 2 }, ...others] };
    const now = await play(browser, baseURL, later, 1);
    const before = stills.slice(0, now.length);
    expect(difference(textOf(before), now, before)).toMatch(
      /^step 120: walker\.x was -\d+\.\d+ and is -\d+\.\d+\. Columns that differ: x, z, /,
    );
  });
}
