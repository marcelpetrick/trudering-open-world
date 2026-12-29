// SPDX-License-Identifier: GPL-3.0-or-later
// Profiling run (M11, REQ-001): npm run perf. Not part of ./localPipeline.sh, as it takes
// minutes and its numbers depend on the machine. See docs/perf.md.
import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

const configuredPort = process.env.PW_PORT ?? "4173";
const port = Number(configuredPort);
if (!/^\d+$/.test(configuredPort) || port < 1 || port > 65_535) {
  throw new Error("PW_PORT must be an integer from 1 to 65535");
}
// The production build, without minification so the CPU profile shows function names.
const outDir = "node_modules/.cache/perf-dist";
const root = resolve(import.meta.dirname, "../..");

export default defineConfig({
  testDir: ".",
  // The other files of the folder have configurations of their own.
  testMatch: "profile.spec.ts",
  outputDir: "../../test-results/perf-runs",
  // One browser at a time: the numbers are for one game on the machine.
  workers: 1,
  fullyParallel: false,
  timeout: 600_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}/`,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    launchOptions: {
      // Software WebGL as in CI, so runs on different machines compare like for like.
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
    },
  },
  webServer: {
    command: `npx vite build --minify false --outDir ${outDir} --emptyOutDir && npx vite preview --outDir ${outDir} --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    // PERF_APP can point to a scratch export of the baseline with the same probes.
    cwd: resolve(process.env.PERF_APP ?? root),
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
