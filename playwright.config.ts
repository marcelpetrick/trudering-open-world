// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig, devices } from "@playwright/test";

const configuredPort = process.env["PW_PORT"] ?? "4173";
const port = Number(configuredPort);
if (!/^\d+$/.test(configuredPort) || port < 1 || port > 65_535) {
  throw new Error("PW_PORT must be an integer from 1 to 65535");
}
// Other worktrees use adjacent PW_PORT values. Keep their production ports free.
const scenePort = ((port + 32_767) % 65_535) + 1;
const sceneURL = `http://127.0.0.1:${scenePort}/`;

const TOUCH_DEVICES = ["iPhone 14", "iPhone 14 landscape", "Pixel 7", "iPad Pro 11"] as const;
const projectName = (device: string) => device.toLowerCase().replaceAll(" ", "-");

const config = defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  forbidOnly: !!process.env["CI"],
  // The hosted CI runner is slow and uneven; timing-based browser tests get one retry there.
  // The flaky tests are listed in docs/plan.md and are to be made robust.
  retries: process.env["CI"] ? 1 : 0,
  fullyParallel: true,
  workers: 2,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: `http://127.0.0.1:${port}/`,
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "scene-build",
      testMatch: [],
      webServer: {
        command: `npx vite build --mode scene-test --outDir node_modules/.cache/scenes-dist --emptyOutDir && npm run preview -- --mode scene-test --outDir node_modules/.cache/scenes-dist --port ${scenePort} --strictPort`,
        url: sceneURL,
        // A full build plus the server start; slow on a loaded machine.
        timeout: 240_000,
      },
    },
    {
      name: "chromium",
      testIgnore: [
        /tests[\\/]e2e[\\/]scenes[\\/]/,
        "**/touch.spec.ts",
        /tests[\\/]e2e[\\/][n-z][^\\/]*\.spec\.ts$/,
      ],
      // Loading the world alone can take 40 s on a slow CI runner, and the tests wait up to 60 s
      // for it (D-026); tests that need more set their own limit.
      timeout: 120_000,
      use: {
        ...devices["Desktop Chrome"],
        // Software WebGL, so the test runs on machines without a GPU (CI).
        launchOptions: {
          args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
        },
      },
    },
    // Touch emulation (REQ-015) on phones and a tablet, in Chromium for every device.
    ...TOUCH_DEVICES.map((device) => ({
      name: projectName(device),
      testMatch: "**/touch.spec.ts",
      timeout: 120_000,
      use: {
        ...devices[device],
        defaultBrowserType: "chromium" as const,
        browserName: "chromium" as const,
        launchOptions: {
          args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
        },
      },
    })),
    {
      name: "scenes",
      testMatch: "**/scenes/*.spec.ts",
      testIgnore: "**/scenes/production.spec.ts",
      workers: 1,
      // Generous limits for a loaded machine; a scene still stops after 5 s of game time.
      timeout: 120_000,
      expect: { timeout: 30_000 },
      dependencies: ["scene-build"],
      snapshotPathTemplate: "{testDir}/golden/{arg}{ext}",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 960, height: 540 },
        deviceScaleFactor: 1,
        // The scene hooks save screenshots only when a test fails.
        screenshot: "off",
        launchOptions: {
          args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
        },
        baseURL: sceneURL,
      },
    },
    // The second half of the full-game tests (files n to z) runs after the short scene tests, so
    // the shards of D-026 each get a similar share of the long tests.
    {
      name: "chromium-late",
      testMatch: /tests[\\/]e2e[\\/][n-z][^\\/]*\.spec\.ts$/,
      testIgnore: "**/touch.spec.ts",
      // Loading the world alone can take 40 s on a slow CI runner, and the tests wait up to 60 s
      // for it (D-026); tests that need more set their own limit.
      timeout: 120_000,
      use: {
        ...devices["Desktop Chrome"],
        // Software WebGL, so the test runs on machines without a GPU (CI).
        launchOptions: {
          args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
        },
      },
    },
    {
      name: "production",
      testMatch: "**/scenes/production.spec.ts",
      // It loads the whole world too, see chromium-late.
      timeout: 120_000,
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
        },
      },
    },
  ],
  webServer: {
    command: `npm run preview -- --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});

// CI runs the touch devices in a job of their own (D-026); a local run has every project.
const part = process.env["PIPELINE_PART"];
if (part === "touch" || part === "e2e") {
  const touch = new Set<string | undefined>(TOUCH_DEVICES.map(projectName));
  config.projects = config.projects?.filter(({ name }) => touch.has(name) === (part === "touch"));
}

export default config;
