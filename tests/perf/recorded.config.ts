// SPDX-License-Identifier: GPL-3.0-or-later
// The recorded runs (REQ-104): npm run recorded. Not part of ./localPipeline.sh, as the stored texts
// belong to one version of the browser. See docs/testing.md.
import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";

const configuredPort = process.env.PW_PORT ?? "4173";
const port = Number(configuredPort);
if (!/^\d+$/.test(configuredPort) || port < 1 || port > 65_535) {
  throw new Error("PW_PORT must be an integer from 1 to 65535");
}
const root = resolve(import.meta.dirname, "../..");
// Built anew for each start, so that the runs never play an older game.
const dist = resolve(root, "node_modules/.cache/recorded-dist");

export default defineConfig({
  testDir: ".",
  testMatch: "recorded.spec.ts",
  outputDir: "../../test-results/recorded-runs",
  workers: 1,
  fullyParallel: false,
  timeout: 180_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}/`,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
    },
  },
  webServer: {
    command:
      `npx vite build --outDir ${dist} --emptyOutDir && ` +
      `npx vite preview --outDir ${dist} --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    cwd: root,
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
