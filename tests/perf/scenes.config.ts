// SPDX-License-Identifier: GPL-3.0-or-later
// The scene benchmark (REQ-073): npm run bench:scenes. Not part of ./localPipeline.sh, as it takes
// minutes and its times depend on the machine. See docs/perf.md.
import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

const configuredPort = process.env.PW_PORT ?? "4173";
const port = Number(configuredPort);
if (!/^\d+$/.test(configuredPort) || port < 1 || port > 65_535) {
  throw new Error("PW_PORT must be an integer from 1 to 65535");
}
const gpu = process.env.BENCH_GPU === "1";
const root = resolve(import.meta.dirname, "../..");
// BENCH_DIST is a build made before, for example that of an older commit.
const given = process.env.BENCH_DIST;
const dist = resolve(root, given ?? "node_modules/.cache/scene-bench-dist");
const serve = `npx vite preview --outDir ${dist} --port ${port} --strictPort`;
// Function names stay readable in the CPU profile of --profile.
const build = `npx vite build --minify false --outDir ${dist} --emptyOutDir`;

export default defineConfig({
  testDir: ".",
  testMatch: "scenes.spec.ts",
  outputDir: "../../test-results/scene-bench-runs",
  workers: 1,
  fullyParallel: false,
  timeout: 1_200_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}/`,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    launchOptions: {
      args: [
        ...(gpu
          ? ["--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu"]
          : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]),
        "--mute-audio",
        "--enable-precise-memory-info",
      ],
    },
  },
  webServer: {
    command: given ? serve : `${build} && ${serve}`,
    url: `http://127.0.0.1:${port}/`,
    cwd: root,
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
