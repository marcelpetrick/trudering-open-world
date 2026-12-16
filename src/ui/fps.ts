// SPDX-License-Identifier: GPL-3.0-or-later
/** Frames per second in the HUD (REQ-029): counted from the frames the game draws. */

/** Length of the averaging window, and so the update interval, in ms. */
export const FPS_WINDOW_MS = 500;

export interface FpsReading {
  readonly fps: number;
  /** Mean frame time in ms over the window. */
  readonly ms: number;
}

export interface FpsMeter {
  /** Records a frame at `now` (ms); returns a reading once per window, else undefined. */
  frame(now: number): FpsReading | undefined;
}

export function createFpsMeter(): FpsMeter {
  let start: number | undefined;
  let frames = 0;
  return {
    frame(now) {
      if (start === undefined) {
        start = now;
        return undefined;
      }
      frames += 1;
      const elapsed = now - start;
      if (elapsed < FPS_WINDOW_MS) return undefined;
      const reading = { fps: (frames * 1000) / elapsed, ms: elapsed / frames };
      start = now;
      frames = 0;
      return reading;
    },
  };
}

export function fpsText({ fps, ms }: FpsReading): string {
  return `${Math.round(fps)} fps · ${ms.toFixed(1)} ms`;
}
