// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: errors that no part caught. They are not hidden: the browser logs them and they are
 * counted. When no picture follows such an error, the game stands still for good; the player then
 * reads that and can load again. The same box helps when the start takes very long.
 */
import type { Notice } from "./notice";

/** No picture for so long after an error means that the game stands still (ms). */
export const STILL = 6000;
/** After so long the start offers to load again; the loading goes on meanwhile (ms). */
export const LONG_START = 60_000;

export const STOPPED = "The game stopped because of an error. Load it again.";
export const SLOW_START =
  "The game still loads. If nothing happens, check the connection and load again.";

export interface WatchOptions {
  readonly page: Pick<Window, "addEventListener"> & {
    setTimeout(work: () => void, ms: number): number;
    clearTimeout(id: number | undefined): void;
  };
  readonly notice: Pick<Notice, "say" | "clear">;
  /** The game draws no pictures now on purpose: a hidden tab or a lost graphics context. */
  readonly rests: () => boolean;
}

export function createWatch({ page, notice, rests }: WatchOptions) {
  let errors = 0;
  let playing = false;
  let still: number | undefined;
  const start = page.setTimeout(() => notice.say("loading", SLOW_START, true), LONG_START);

  function check() {
    still = undefined;
    if (rests()) wait();
    else notice.say("stopped", STOPPED, true);
  }
  function wait() {
    still ??= page.setTimeout(check, STILL);
  }
  function failed() {
    errors++;
    if (playing) wait();
  }
  page.addEventListener("error", ({ message }) => {
    // The browser moves such a notification to the next picture; nothing failed.
    if (!message.startsWith("ResizeObserver loop")) failed();
  });
  page.addEventListener("unhandledrejection", failed);

  return {
    /** Uncaught errors so far. */
    get errors() {
      return errors;
    },
    /** The start is over, well or not. */
    started() {
      page.clearTimeout(start);
      notice.clear("loading");
    },
    /** A picture is complete. */
    drawn() {
      playing = true;
      if (still === undefined) {
        notice.clear("stopped");
        return;
      }
      page.clearTimeout(still);
      still = undefined;
    },
  };
}
