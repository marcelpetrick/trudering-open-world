// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type CDPSession, type Page } from "@playwright/test";

const OUT = resolve(process.env.PERF_OUT ?? "test-results/perf");
// Extra page parameters, for example PERF_QUERY="&quality=high" for the high look (D-023).
const QUERY = process.env.PERF_QUERY ?? "";
const WINDOW_MS = 20_000;
const POSES = ["start", "drive", "junction", "fly"] as const;
const RUNTIME_SAMPLES = new Set(["(idle)", "(program)", "(garbage collector)"]);

interface CpuProfile {
  nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }[];
  samples?: number[];
  timeDeltas?: number[];
}

/** Group by function and source position, summing samples across call stacks. */
function selfTimes({ nodes, samples = [], timeDeltas = [] }: CpuProfile) {
  const byNode = new Map<number, number>();
  samples.forEach((node, index) => {
    byNode.set(node, (byNode.get(node) ?? 0) + (timeDeltas[index] ?? 0) / 1000);
  });
  const byFunction = new Map<string, number>();
  for (const { id, callFrame } of nodes) {
    const { functionName, url, lineNumber } = callFrame;
    const file = url.split("/").at(-1);
    const name = (functionName || "(anonymous)") + (file ? ` ${file}:${lineNumber + 1}` : "");
    byFunction.set(name, (byFunction.get(name) ?? 0) + (byNode.get(id) ?? 0));
  }
  return [...byFunction]
    .filter(([, ms]) => ms > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, ms]) => ({ name, ms: Number(ms.toFixed(2)) }));
}

async function heap(cdp: CDPSession) {
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize, totalSize } = await cdp.send("Runtime.getHeapUsage");
  return { usedMiB: usedSize / 2 ** 20, totalMiB: totalSize / 2 ** 20 };
}

async function startDrive(page: Page) {
  await page.evaluate(() => {
    const { __teleport } = window as unknown as {
      __teleport: (who: "car", x: number, z: number, heading: number, speed: number) => void;
    };
    // The Turnerstraße car spawn in the world manifest.
    __teleport("car", -83.16047013745579, -88.89093815658724, -0.9087856784207163, 50 / 3.6);
  });
}

async function measure(page: Page, driving: boolean) {
  if (!driving) {
    await page.waitForTimeout(WINDOW_MS);
    return;
  }
  await page.keyboard.down("KeyW");
  try {
    for (let left = WINDOW_MS; left > 0; left -= 3_000) {
      await startDrive(page);
      await page.waitForTimeout(Math.min(left, 3_000));
    }
  } finally {
    await page.keyboard.up("KeyW");
  }
}

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

for (const pose of POSES) {
  test(`profile: ${pose}`, async ({ page, browser }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(`./?npc=1&teleport&profile${QUERY}`);
    await page.waitForFunction(() => window.__game?.profile !== undefined, null, {
      timeout: 90_000,
    });
    const capture = await page.evaluate((pose) => window.__game?.profile?.prepare(pose), pose);
    if (!capture) throw new Error("Missing profiling hook");
    expect(capture.ticks).toBe(pose === "junction" ? 360 : 60);
    expect(capture.layers.find(({ name }) => name === "all")?.triangles).toBeGreaterThan(0);
    await page.addStyleTag({ content: ".hud, #sources { visibility: hidden !important; }" });
    await page.locator("body > canvas").screenshot({ path: join(OUT, `${pose}.png`) });
    const initialNpc = await page.evaluate(() => window.__game?.npc);
    if (pose === "junction") expect(initialNpc?.drawnCars).toBeGreaterThan(0);

    const cdp = await page.context().newCDPSession(page);
    const heapBefore = await heap(cdp);
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
    const start = Date.now();
    await page.evaluate(() => {
      const profile = window.__game?.profile;
      if (!profile) throw new Error("Missing profiling hook");
      profile.reset();
      profile.resume();
    });
    await measure(page, pose === "drive");
    const { profile } = await cdp.send("Profiler.stop");
    const elapsedMs = Date.now() - start;
    const game = await page.evaluate(() => {
      const game = window.__game;
      const profile = game?.profile;
      if (!game || !profile) throw new Error("Missing profiling hook");
      const { mode, npc, car } = game;
      return {
        mode,
        npc,
        car: { x: car.x, z: car.z, speed: car.speed },
        sections: profile.sections,
        counts: profile.counts,
      };
    });
    const heapAfter = await heap(cdp);
    const top = selfTimes(profile);
    const browserVersion = browser.version();
    writeFileSync(join(OUT, `${pose}.cpuprofile`), JSON.stringify(profile));
    writeFileSync(
      join(OUT, `${pose}.json`),
      `${JSON.stringify(
        {
          browserVersion,
          elapsedMs,
          capture,
          initialNpc,
          ...game,
          heap: { before: heapBefore, after: heapAfter },
          top: top.filter(({ name }) => !RUNTIME_SAMPLES.has(name)).slice(0, 15),
          runtime: top.filter(({ name }) => RUNTIME_SAMPLES.has(name)),
          errors,
        },
        null,
        2,
      )}\n`,
    );
    expect(game.sections.render?.count).toBeGreaterThan(1);
    expect(errors).toEqual([]);
  });
}
