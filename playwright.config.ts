// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig, devices, type Project } from "@playwright/test";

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

/** The whole game in desktop Chrome with software WebGL, so it runs without a GPU (CI). */
const FULL_GAME = {
  // Loading the world alone can take 40 s on a slow CI runner, and the tests wait up to 60 s
  // for it (D-026); tests that need more set their own limit.
  timeout: 120_000,
  use: {
    ...devices["Desktop Chrome"],
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
    },
  },
};

/** The tests of the full game about vehicles and the police: about 40 % of their time. */
const DRIVE_TESTS =
  /[\\/]e2e[\\/](arrest|bicycle|boost|border|borrow|bus|car\w*|checks|honk|leave_call|missions|npc_ai|plane|police|race|repair_fps|speedometer|stunts|tracks|traffic|vehicles)\.spec\.ts$/;

/** The scenes that drive and walk; none of them compares a picture. */
const MOTION_SCENES = /[\\/]scenes[\\/](car_\w+|movement)\.spec\.ts$/;

/** Scenes with a fixed camera and a manual clock, one at a time. */
const SCENE = {
  workers: 1,
  // Generous limits for a loaded machine; a scene still stops after 5 s of game time.
  timeout: 120_000,
  dependencies: ["scene-build"],
  snapshotPathTemplate: "{testDir}/golden/{arg}{ext}",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 1,
    // The scene hooks save screenshots only when a test fails.
    screenshot: "off" as const,
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
    },
    baseURL: sceneURL,
  },
} satisfies Project;

const config = defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  forbidOnly: !!process.env["CI"],
  // The hosted CI runner is slow and uneven; timing-based browser tests get one retry there.
  // The flaky tests are listed in docs/plan.md and are to be made robust.
  retries: process.env["CI"] ? 1 : 0,
  // Waits count real time. A slow machine needs more than the usual 5 s for half a second of the game.
  expect: { timeout: 30_000 },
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
      testIgnore: [/tests[\\/]e2e[\\/]scenes[\\/]/, "**/touch.spec.ts", DRIVE_TESTS],
      ...FULL_GAME,
    },
    { name: "chromium-drive", testMatch: DRIVE_TESTS, ...FULL_GAME },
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
      testIgnore: ["**/scenes/production.spec.ts", MOTION_SCENES],
      ...SCENE,
    },
    // About 7 minutes of scenes without a reference picture. In CI they run after the tests of the
    // touch devices, so that the two jobs of the other scenes stay short (D-026).
    { name: "scenes-motion", testMatch: MOTION_SCENES, ...SCENE },
    {
      name: "production",
      testMatch: "**/scenes/production.spec.ts",
      ...FULL_GAME,
    },
  ],
  webServer: {
    command: `npm run preview -- --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});

// CI runs these projects in jobs of their own (D-026), and the e2e shards run all others. The
// shares of the shards are in localPipeline.sh. A local run has every project. The build for the
// scenes has no tests; it goes wherever scenes run.
const PARTS: Record<string, readonly string[]> = {
  drive: ["chromium-drive"],
  touch: [...TOUCH_DEVICES.map(projectName), "scenes-motion"],
  scenes: ["scenes", "production"],
};
const part = process.env["PIPELINE_PART"] ?? "all";
const own = PARTS[part];
if (own || part === "e2e") {
  const elsewhere = Object.values(PARTS).flat();
  config.projects = config.projects?.filter(({ name = "" }) => {
    if (name === "scene-build") return own?.some((project) => project.startsWith("scenes"));
    return own ? own.includes(name) : !elsewhere.includes(name);
  });
}

export default config;
