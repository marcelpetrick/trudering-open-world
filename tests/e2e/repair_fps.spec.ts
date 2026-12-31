// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-030: holding R repairs the car, from 0 to 100 % in 3 s, for free.
// REQ-029: the HUD shows the frames per second the game actually draws.
// REQ-072: the box of the frame rate costs next to nothing, because it changes once per second.
import { graphics, SLOW } from "./helpers/guard";
import { withoutPicture } from "./helpers/layout";
import { expect, test, type Page } from "./helpers/test";

/** A free 7 m run up to a real trunk of the slice (tree at x -84.5, z -94.9), facing +z. */
const START = { x: -84.5, z: -101.9, heading: 0 };

const health = (page: Page) => page.evaluate(() => window.__game?.car.health ?? NaN);

// Without a graphics card one picture can take 5 s, and the first number needs four of them.
const FIRST_NUMBER = { timeout: 60_000 };

// The box is small at first (REQ-029); the large one shows the graph at its full size.
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    window.localStorage.setItem("trudering-open-world.fps-box", "large");
  }),
);

test("the HUD shows frames per second that change over time", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const box = page.locator("#fps");
  await expect(box.locator(".fps-value")).toHaveText(/^\d+fps$/, FIRST_NUMBER);
  await expect(box.locator(".fps-ms")).toHaveText(/^\d+\.\d ms$/);
  // REQ-072: the colour has a word, and the graph has its columns and lines.
  await expect(box.locator(".fps-word")).toHaveText(/^(● smooth|▲ fair|■ slow)$/);
  await expect(box.locator("svg path")).toHaveCount(3);
  const first = await page.evaluate(() => window.__game?.fps);
  expect(first?.fps).toBeGreaterThan(0);
  // A new reading arrives after every second of drawn frames.
  await expect.poll(() => page.evaluate(() => window.__game?.fps), FIRST_NUMBER).not.toEqual(first);
});

test("the frames per second match the frames actually drawn", async ({ page }) => {
  // A slow software renderer can take several seconds for one frame, so the window is counted in
  // drawn frames, not in seconds.
  test.setTimeout(300_000);
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await expect(page.locator("#fps .fps-value")).toHaveText(/^\d/, FIRST_NUMBER);
  // Until 6 more frames are drawn, count them and average the HUD readings. On a busy GPU the game
  // skips drawing some animation frames; the counter must show the drawn ones, not the callbacks.
  const { drawnRate, shown, readings } = await page.evaluate(async () => {
    const game = window.__game;
    if (!game) throw new Error("window.__game is not set");
    const start = performance.now();
    const firstFrames = game.drawn.frames;
    const values: number[] = [];
    let last = game.fps;
    while (game.drawn.frames - firstFrames < 6 && performance.now() - start < 120_000) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (game.fps && game.fps !== last) values.push(game.fps.fps);
      last = game.fps;
    }
    const seconds = (performance.now() - start) / 1000;
    const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
    return {
      drawnRate: (game.drawn.frames - firstFrames) / seconds,
      shown: mean,
      readings: values.length,
    };
  });
  expect(drawnRate).toBeGreaterThan(0);
  expect(readings).toBeGreaterThan(0);
  // Few readings fall into the window when frames are slow, so the bounds are wide; counting
  // skipped callbacks was off by a factor of 80.
  expect(shown / drawnRate).toBeGreaterThan(0.4);
  expect(shown / drawnRate).toBeLessThan(2.5);
});

test("REQ-072 the graph is drawn once per second, not in every frame", async ({ page }) => {
  // Without the 3D picture there are many frames per second, also without a graphics card.
  await withoutPicture(page);
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  const graph = page.locator("#fps .fps-graph svg");
  await expect(graph).toBeVisible(FIRST_NUMBER);
  const { frames, changes } = await page.evaluate(async () => {
    const game = window.__game;
    const picture = document.querySelector("#fps .fps-graph svg")?.parentElement;
    if (!game || !picture) throw new Error("the game has no frame rate box");
    let changes = 0;
    const observer = new MutationObserver((records) => {
      changes += records.filter(({ addedNodes }) => addedNodes.length > 0).length;
    });
    observer.observe(picture, { childList: true });
    const before = game.drawn.frames;
    await new Promise((resolve) => setTimeout(resolve, 3000));
    observer.disconnect();
    return { frames: game.drawn.frames - before, changes };
  });
  // Enough frames to tell the two apart.
  expect(frames).toBeGreaterThan(8);
  expect(changes).toBeGreaterThan(0);
  expect(changes).toBeLessThanOrEqual(4);
});

test("REQ-072 the graph leaves out the time of the first picture, which belongs to loading", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await withoutPicture(page);
  // Each picture up to __ready takes 2 s longer here, as on a slow computer.
  await page.addInitScript(() => {
    let ready = false;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      request((now) => {
        callback(now);
        const end = performance.now() + (ready ? 0 : 2000);
        while (performance.now() < end);
      });
    Object.defineProperty(window, "__ready", {
      get: () => ready,
      set: (value: boolean) => {
        const end = performance.now() + 2000;
        while (performance.now() < end);
        ready = value;
        const number = document.querySelector("#fps .fps-value b") as HTMLElement;
        const observer = new MutationObserver(() => {
          observer.disconnect();
          const longest = document.querySelector("#fps .fps-spike")?.textContent;
          number.dataset.first = JSON.stringify([
            longest ? Number.parseInt(longest) : 0,
            performance.now() - end,
          ]);
        });
        observer.observe(number, { childList: true });
      },
    });
  });
  await page.goto("./");
  const number = page.locator("#fps .fps-value b");
  await expect(number).toHaveAttribute("data-first", /,/, { timeout: 120_000 });
  const first = JSON.parse((await number.getAttribute("data-first")) ?? "") as [number, number];
  // At any speed, no picture since then can be longer than the time since then.
  expect(first[0]).toBeLessThanOrEqual(Math.ceil(first[1]));
});

test("REQ-072 the graph leaves out the first picture after a lost graphics context", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await withoutPicture(page);
  // That picture draws every kind of car again. Here it takes 12 s longer, and 10 s are in the graph.
  await page.addInitScript(() => {
    let slow = false;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      request((now) => {
        // A picture with a time before the restart would not count anyway.
        callback(slow ? performance.now() : now);
        if (!slow) return;
        slow = false;
        const end = performance.now() + 12_000;
        while (performance.now() < end);
        // The page reads the box itself: a slow test would come when the graph has moved on.
        const number = document.querySelector("#fps .fps-value b") as HTMLElement;
        const observer = new MutationObserver(() => {
          observer.disconnect();
          number.dataset.longest = document.querySelector("#fps .fps-spike")?.textContent ?? "";
        });
        observer.observe(number, { childList: true });
      });
    window.addEventListener("webglcontextrestored", () => (slow = true), true);
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, SLOW);
  await graphics(page, "lose");
  await expect(page.getByRole("alert")).toContainText("took the picture away", SLOW);
  await graphics(page, "restore");
  const number = page.locator("#fps .fps-value b");
  await expect(number).toHaveAttribute("data-longest", /ms/, SLOW);
  const longest = Number.parseInt((await number.getAttribute("data-longest")) ?? "");
  console.log(`Longest picture after the loss: ${longest} ms`);
  expect(longest).toBeLessThan(12_000);
});

test("REQ-072 the box keeps its height at each speed, so the touch buttons below it stay in place", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await withoutPicture(page);
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 });
  const heights = await page.evaluate(() => {
    const box = document.querySelector("#fps") as HTMLElement;
    // A copy, because the game writes into the box itself.
    const copy = box.cloneNode(true) as HTMLElement;
    copy.dataset.size = "small";
    box.after(copy);
    const [time, word] = [".fps-ms", ".fps-word"].map((name) => copy.querySelector(name));
    if (!time || !word) throw new Error("no text in the box");
    // Before the first number both are empty. Each sign can come from another font, and a font can
    // be much taller than its text.
    const tall = '<span style="font-size: 200%">■</span> slow';
    return ["", "● smooth", "▲ fair", "■ slow", tall].map((text) => {
      time.textContent = text && "16.7 ms";
      word.innerHTML = text;
      return copy.getBoundingClientRect().height;
    });
  });
  expect(heights[0]).toBeGreaterThan(40);
  expect(new Set(heights).size, heights.join(", ")).toBe(1);
});

test("holding R repairs a crashed car point by point and stops at 100 %", async ({ page }) => {
  // The crash and the repair wait for health values, not for wall time.
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/turnerschule/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: {
        ...manifest,
        spawn: {
          player: [START.x, 0, START.z - 4, START.heading],
          car: [START.x, 0, START.z, START.heading],
        },
      },
    });
  });
  await page.goto("./");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await page.keyboard.press("KeyF");
  await expect(page.locator("#mode")).toHaveText("Car · 0 km/h");
  await expect(page.locator("#controls")).toContainText("R repair");

  // Drive into the trunk once and wait for its speed-based cost.
  await page.keyboard.down("KeyW");
  await expect.poll(() => health(page), { timeout: 30_000, intervals: [10] }).toBeLessThan(100);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("Space");
  await expect
    .poll(() => page.evaluate(() => window.__game?.car.speed), { timeout: 10_000 })
    .toBe(0);
  await page.keyboard.up("Space");
  const damaged = await health(page);
  expect(damaged).toBeLessThan(100);

  // Hold R: the health climbs one point at a time and the HUD says so.
  await page.keyboard.down("KeyR");
  await expect(page.locator("#mode")).toContainText("Repairing");
  // The damaged value counts as seen: a small dent can be repaired before the first poll.
  const seen = new Set<number>([damaged]);
  await expect
    .poll(
      async () => {
        const value = await health(page);
        seen.add(value);
        return value;
      },
      { timeout: 30_000, intervals: [20] },
    )
    .toBe(100);
  await page.keyboard.up("KeyR");
  await expect(page.locator("#mode")).not.toContainText("Repairing");
  // Steps of one point from the damaged value to 100, never past 100.
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(damaged);
  expect(Math.max(...seen)).toBe(100);
  expect([...seen].every((value) => Number.isInteger(value))).toBe(true);
  expect(seen.size).toBeGreaterThan(1);
  await expect(page.locator("#car-health")).toHaveAttribute("aria-valuenow", "100");
  expect(errors).toEqual([]);
});
