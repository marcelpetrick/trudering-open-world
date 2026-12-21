// SPDX-License-Identifier: GPL-3.0-or-later
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, release } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { fileBytes, medianMetrics, scenarioMetrics } from "./metrics.ts";

const app = resolve(process.env.BENCH_APP ?? ".");
const out = resolve(process.env.BENCH_OUT ?? "test-results/benchmark");
const poses = ["start", "drive", "fly", "junction"] as const;
type Pose = (typeof poses)[number];
const readyTimeout = 120_000;
const viewport = { width: 960, height: 540 };

async function freshPage<T>(browser: Browser, baseURL: string, run: (page: Page) => Promise<T>) {
  const context = await browser.newContext({
    baseURL,
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
  });
  const errors: string[] = [];
  try {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    const result = await run(page);
    expect(errors).toEqual([]);
    return result;
  } finally {
    await context.close();
  }
}

async function coldLoad(page: Page) {
  await page.goto("./?quality=low&npc=1&volume=0", { waitUntil: "commit", timeout: readyTimeout });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: readyTimeout });
  return page.evaluate(
    () => performance.getEntriesByName("world-ready", "mark")[0]?.startTime ?? 0,
  );
}

async function measure(page: Page, pose: Pose) {
  await page.goto("./?quality=low&npc=1&volume=0&teleport&profile", { timeout: readyTimeout });
  await page.waitForFunction(() => window.__game?.profile !== undefined, null, {
    timeout: readyTimeout,
  });
  const prepared = await page.evaluate((pose) => window.__game?.profile?.prepare(pose), pose);
  if (!prepared) throw new Error(`Missing profiling hook for ${pose}`);
  expect(prepared.ticks).toBe(pose === "junction" ? 360 : 60);

  await page.evaluate(() => {
    const gl = document.querySelector("canvas")?.getContext("webgl2");
    if (!gl) throw new Error("Missing benchmark WebGL context");
    gl.finish();
  });
  if (pose === "drive") await page.keyboard.down("KeyW");
  await page.evaluate((driving) => {
    const game = window.__game;
    const profile = game?.profile;
    if (!game || !profile) throw new Error("Missing profiling hook");
    if (driving) {
      const { __teleport } = window as unknown as {
        __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
      };
      // Restart the Turnerstraße segment every three seconds of simulation.
      let restartAt = game.ticks;
      const restart = () => {
        if (game.ticks >= restartAt) {
          __teleport("car", -83.16047013745579, -88.89093815658724, -0.9087856784207163, 50 / 3.6);
          restartAt = game.ticks + 180;
        }
        requestAnimationFrame(restart);
      };
      restart();
    }
    profile.reset();
    profile.resume();
  }, pose === "drive");
  await page.waitForFunction(
    () => (window.__game?.profile?.sections.interval?.count ?? 0) >= 12,
    null,
    { polling: 250, timeout: readyTimeout },
  );
  const sections = await page.evaluate(() => window.__game?.profile?.sections);
  if (pose === "drive") await page.keyboard.up("KeyW");
  if (!sections) throw new Error(`Missing frame samples for ${pose}`);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  return { renderer: prepared.renderer, metrics: scenarioMetrics(sections, usedSize) };
}

test("benchmark three cold runs and four scene views", async ({ browser, baseURL }) => {
  if (!baseURL) throw new Error("Missing benchmark server URL");
  const version = readFileSync(join(app, "VERSION"), "utf8").trim();
  const commit =
    process.env.BENCH_COMMIT ??
    execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: app,
      encoding: "utf8",
    }).trim();
  const assets = process.env.BENCH_ASSETS ?? join(app, "dist/assets");
  const bytes = {
    jsBytes: fileBytes(assets, ".js"),
    worldBytes: fileBytes(join(app, "web/public/world")),
  };
  expect(bytes.jsBytes).toBeGreaterThan(0);
  expect(bytes.worldBytes).toBeGreaterThan(0);
  mkdirSync(out, { recursive: true });

  async function run(index: number, url: string) {
    const date = new Date().toISOString();
    const coldLoadMs = await freshPage(browser, url, coldLoad);
    expect(coldLoadMs).toBeGreaterThan(0);
    const scenarios = {} as Record<Pose, Awaited<ReturnType<typeof measure>>["metrics"]>;
    let renderer = "";
    for (const pose of poses) {
      const reading = await freshPage(browser, url, (page) => measure(page, pose));
      renderer = reading.renderer;
      scenarios[pose] = reading.metrics;
    }
    const result = {
      version,
      commit,
      date,
      run: index,
      machine: {
        cpu: cpus()[0]?.model,
        platform: platform(),
        arch: arch(),
        osRelease: release(),
        renderer,
      },
      browser: browser.version(),
      viewport,
      ...bytes,
      coldLoadMs,
      ...scenarios,
    };
    writeFileSync(join(out, `run-${index}.json`), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`Run ${index}/3 recorded in ${out}`);
    return result;
  }

  const first = await run(1, baseURL);
  const second = await run(2, baseURL);
  const third = await run(3, baseURL);
  const median = {
    ...bytes,
    ...medianMetrics([
      { coldLoadMs: first.coldLoadMs },
      { coldLoadMs: second.coldLoadMs },
      { coldLoadMs: third.coldLoadMs },
    ]),
    ...Object.fromEntries(
      poses.map((pose) => [pose, medianMetrics([first[pose], second[pose], third[pose]])]),
    ),
  };
  writeFileSync(join(out, "median.json"), `${JSON.stringify(median, null, 2)}\n`);
  console.log(JSON.stringify(median, null, 2));
});
