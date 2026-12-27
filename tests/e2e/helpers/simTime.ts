// SPDX-License-Identifier: GPL-3.0-or-later
// Waits on the game's own clock, not on wall-clock time. On a loaded machine or the hosted CI
// runner the page can simulate slower than real time and draw a frame only every few seconds.
import type { Page } from "@playwright/test";

/** Fixed simulation steps per second (the game steps at 60 Hz). */
export const TICKS_PER_SECOND = 60;

/** The current simulation step. */
export async function ticks(page: Page): Promise<number> {
  const value = await page.evaluate(() => window.__game?.ticks);
  if (value === undefined) throw new Error("window.__game is not set");
  return value;
}

/** Waits until the simulation has run `count` more steps than at `from`. */
export async function ticksPassed(page: Page, from: number, count: number) {
  await page.waitForFunction(
    ([start, n]) => (window.__game?.ticks ?? -1) >= start + n,
    [from, count] as const,
    {
      timeout: 60_000,
    },
  );
}

/** Holds a key down for `seconds` of simulated time. */
export async function holdFor(page: Page, key: string, seconds: number) {
  await page.keyboard.down(key);
  const from = await ticks(page);
  await ticksPassed(page, from, Math.round(seconds * TICKS_PER_SECOND));
  await page.keyboard.up(key);
}

/**
 * Waits until a frame drawn at or after simulation step `tick` is on the canvas. The figure and
 * the mover shadow are updated only when a frame is drawn.
 */
export async function drawnSince(page: Page, tick: number) {
  await page.waitForFunction((t) => (window.__game?.drawn.ticks ?? -1) >= t, tick, {
    timeout: 60_000,
  });
}

/**
 * Waits until a new frame is drawn. Key presses change the mode between frames without a new
 * simulation step, so the step count alone cannot tell a fresh frame from the last one.
 */
export async function drawnNow(page: Page) {
  const frames = await page.evaluate(() => window.__game?.drawn.frames);
  if (frames === undefined) throw new Error("window.__game is not set");
  await page.waitForFunction((n) => (window.__game?.drawn.frames ?? -1) > n, frames, {
    timeout: 60_000,
  });
}

/** Waits until the parts that load after the first picture are there, with their shaders. */
export const allLoaded = (page: Page) =>
  page.waitForFunction(() => window.__game?.loading === 0, null, { timeout: 120_000 });
