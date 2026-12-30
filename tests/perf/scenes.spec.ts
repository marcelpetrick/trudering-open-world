// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: plays the typical scenes (scenes.ts) and writes one JSON file with the numbers.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { dirname, resolve } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { parseRoadGraph } from "../../src/npc/graph";
import { topAllocations, topFunctions } from "./cpuProfile.ts";
import { installLayers } from "./layerCount.ts";
import { layerRows, layerTable, type LayerRow } from "./layerTable.ts";
import { installMeter, playScene } from "./pageDriver.ts";
import { scenePoses } from "./route.ts";
import { posed, RACE_GAP, SCENES, type BenchScene } from "./scenes.ts";
import { frameStats, quietest, sceneResult, type SceneResult } from "./sceneStats.ts";

const gpu = process.env.BENCH_GPU === "1";
const runs = Number(process.env.BENCH_RUNS ?? "1");
const out = resolve(process.env.BENCH_OUT ?? "test-results/scenes.json");
const sampling = process.env.BENCH_PROFILE === "1";
const layers = process.env.BENCH_LAYERS === "1";
const wanted = process.env.BENCH_SCENES?.split(",");
const picked = SCENES.filter(({ name }) => !wanted || wanted.includes(name));
/** Frames before the measured ones. */
const WARMUP = 180;
/** BENCH_QUERY adds to the address, for example people=200&cars=30. */
const QUERY = ["npc=1&quality=high&volume=0", process.env.BENCH_QUERY].filter(Boolean).join("&");
const READY = { timeout: 180_000 };

const graph = parseRoadGraph(
  JSON.parse(readFileSync("web/public/world/turnerschule/roadgraph.json", "utf8")),
);

async function withPage<T>(
  browser: Browser,
  baseURL: string,
  storage: Readonly<Record<string, string>>,
  run: (page: Page) => Promise<T>,
) {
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
    }, storage);
    const result = await run(page);
    expect(errors).toEqual([]);
    return result;
  } finally {
    await context.close();
  }
}

/** A page of its own that no other can read gets a clock of 5 µs instead of 100 µs. */
async function isolate(page: Page) {
  await page.route(/\/(\?[^/]*)?$|(roadView|lawn)Worker/, async (route) => {
    const response = await route.fetch();
    const headers = {
      ...response.headers(),
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-embedder-policy": "require-corp",
    };
    await route.fulfill({ response, headers });
  });
}

/** Time from the start of the navigation to the first picture and to the last file. */
async function loadTimes(page: Page) {
  await page.goto(`./?${QUERY}`, { waitUntil: "commit", ...READY });
  await page.waitForFunction(() => window.__ready === true, null, READY);
  // Two seconds without a new file: all is loaded.
  await page.waitForLoadState("networkidle", READY);
  await page.waitForTimeout(2000);
  await page.waitForLoadState("networkidle", READY);
  return page.evaluate(() => {
    const files = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    return {
      firstPictureMs: Math.round(performance.getEntriesByName("world-ready")[0]?.startTime ?? 0),
      allLoadedMs: Math.round(Math.max(...files.map(({ responseEnd }) => responseEnd))),
    };
  });
}

async function play(page: Page, scene: BenchScene) {
  await isolate(page);
  await page.addInitScript(installMeter);
  const search = [QUERY, "teleport", "profile", scene.query].filter(Boolean).join("&");
  await page.goto(`./?${search}`, READY);
  await page.waitForFunction(() => window.__game?.profile !== undefined, null, READY);
  if (layers) await page.evaluate(installLayers);
  const poses = scenePoses(graph, posed(scene));
  const cdp = sampling ? await page.context().newCDPSession(page) : undefined;
  await cdp?.send("Profiler.enable");
  await cdp?.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp?.send("Profiler.start");
  await cdp?.send("HeapProfiler.startSampling", {
    samplingInterval: 32_768,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  const played = await page.evaluate(playScene, {
    ...{ scene, poses, warmup: WARMUP, gpu, gap: RACE_GAP, layers },
  });
  const profile = (await cdp?.send("Profiler.stop"))?.profile;
  const heap = (await cdp?.send("HeapProfiler.stopSampling"))?.profile;
  if (profile) {
    writeFileSync(out.replace(/\.json$/, `-${scene.name}.cpuprofile`), JSON.stringify(profile));
  }
  expect(played.quality).toBe("high");
  expect(played.isolated).toBe(true);
  return {
    ...played,
    top: profile && topFunctions(profile, 25),
    garbage: heap && topAllocations(heap.head, 25),
  };
}

const loads: { firstPictureMs: number; allLoadedMs: number }[] = [];
const scenes: Record<string, SceneResult & Record<string, unknown>> = {};
const tables: Record<string, readonly LayerRow[]> = {};
let renderer = "";

test.describe.configure({ mode: "serial" });
test.beforeAll(() => mkdirSync(dirname(out), { recursive: true }));

if (!wanted || wanted.includes("load")) {
  test("load", async ({ browser, baseURL }) => {
    for (let run = 0; run < Math.max(runs, 1); run++) {
      loads.push(await withPage(browser, baseURL as string, {}, loadTimes));
    }
    console.log("load", JSON.stringify(loads));
  });
}

for (const scene of picked) {
  test(scene.name, async ({ browser, baseURL }) => {
    const results: SceneResult[] = [];
    const cards: number[][] = [];
    let last:
      Pick<Awaited<ReturnType<typeof play>>, "end" | "top" | "garbage" | "skipped"> | undefined;
    for (let run = 0; run < runs; run++) {
      const { rows, longTasks, ...rest } = await withPage(
        browser,
        baseURL as string,
        scene.storage ?? {},
        (page) => play(page, scene),
      );
      results.push(sceneResult(rows, longTasks));
      ({ renderer } = rest);
      cards.push(rest.cardMs);
      last = { end: rest.end, top: rest.top, garbage: rest.garbage, skipped: rest.skipped };
      if (rest.layers) tables[scene.name] = layerRows(rest.layers);
    }
    const result = quietest(results);
    const means = results.map(({ cpu }) => cpu.mean);
    // The run in which the card was quickest, as with the other times.
    const [card] = cards
      .filter((times) => times.length > 0)
      .map(frameStats)
      .sort((a, b) => a.mean - b.mean);
    scenes[scene.name] = {
      ...{ ...result, what: scene.what, means, card, ...last, layers: tables[scene.name] },
    };
    const { cpu, groups, calls, triangles } = result;
    console.log(
      scene.name,
      JSON.stringify({ cpu, card, groups, calls, triangles, means, end: last?.end }),
    );
  });
}

test.afterAll(({ browser }) => {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const fastest = (name: "firstPictureMs" | "allLoadedMs") =>
    loads.length ? Math.min(...loads.map((load) => load[name])) : 0;
  const run = {
    commit: process.env.BENCH_LABEL ?? git("rev-parse", "--short", "HEAD"),
    version: readFileSync("VERSION", "utf8").trim(),
    date: new Date().toISOString(),
    machine: `${cpus()[0]?.model ?? "?"} · ${renderer}`,
    settings: {
      mode: gpu ? "gpu" : "cpu",
      size: "1280x720",
      query: QUERY,
      warmup: WARMUP,
      runs,
      sampling,
      browser: browser.version(),
    },
    loadAverage: loadavg(),
    load: { firstPictureMs: fastest("firstPictureMs"), allLoadedMs: fastest("allLoadedMs"), loads },
    scenes,
  };
  writeFileSync(out, `${JSON.stringify(run, null, 2)}\n`);
  if (layers) console.log(layerTable(tables));
  console.log(`Written: ${out}`);
});
