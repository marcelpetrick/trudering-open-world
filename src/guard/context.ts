// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: the graphics card can take the picture away at any time (a driver restarts, a laptop
 * wakes up, too many tabs draw). The game then waits, says so, and goes on when the browser gives
 * the picture back. If that takes too long, it offers to load again.
 */
import type { Notice } from "./notice";

/** So long the game only waits, before it offers to load again (ms). */
export const RESTORE_WAIT = 8000;

export const LOST = "The graphics card took the picture away. The game waits for it.";
export const NOT_BACK = "The graphics card does not give the picture back. Load the game again.";

export interface ContextOptions {
  /** The canvas; three.js listens on it first, so it is ready again when `restore` runs. */
  readonly canvas: Pick<EventTarget, "addEventListener">;
  readonly notice: Pick<Notice, "say" | "clear">;
  /** Stops the simulation, the picture and the sound. */
  readonly pause: () => void;
  /** Makes again what was drawn once and lived only on the graphics card. */
  readonly restore: () => void;
  readonly resume: () => void;
  readonly warn: (error: unknown) => void;
  readonly timers: {
    setTimeout(work: () => void, ms: number): number;
    clearTimeout(id: number | undefined): void;
  };
}

export function guardContext(options: ContextOptions) {
  const { canvas, notice, timers } = options;
  let lost = false;
  let losses = 0;
  let timer: number | undefined;

  canvas.addEventListener("webglcontextlost", (event) => {
    // Without this the browser never gives the context back.
    event.preventDefault();
    losses++;
    timers.clearTimeout(timer);
    timer = timers.setTimeout(() => notice.say("graphics", NOT_BACK, true), RESTORE_WAIT);
    notice.say("graphics", LOST, false);
    if (lost) return;
    lost = true;
    options.pause();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    timers.clearTimeout(timer);
    try {
      options.restore();
    } catch (error) {
      options.warn(error);
      notice.say("graphics", NOT_BACK, true);
      return;
    }
    lost = false;
    notice.clear("graphics");
    options.resume();
  });
  return {
    get lost() {
      return lost;
    },
    /** How often the context was lost, for the tests. */
    get losses() {
      return losses;
    },
  };
}
