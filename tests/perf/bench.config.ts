// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

const portText = process.env.PW_PORT ?? "4173";
const port = Number(portText);
if (!/^\d+$/.test(portText) || port < 1 || port > 65_535) {
  throw new Error("PW_PORT must be an integer from 1 to 65535");
}
const url = `http://127.0.0.1:${port}/`;

export default defineConfig({
  testDir: ".",
  testMatch: ["bench.spec.ts", "budget.spec.ts"],
  outputDir: "../../test-results/bench",
  workers: 1,
  timeout: 1_800_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: url,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
    },
  },
  webServer: {
    command: `npm run preview -- --port ${port} --strictPort`,
    cwd: resolve(process.env.BENCH_APP ?? "."),
    url,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
