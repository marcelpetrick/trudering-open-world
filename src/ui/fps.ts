// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Frames per second (REQ-029, REQ-072): counted from the frames the game draws. Beside the mean of
 * each second it keeps the longest frame of each tenth of a second, so that no spike is hidden.
 */

/** Length of the counting window, and so the update interval, in ms. */
export const FPS_WINDOW_MS = 1000;
/** The history: this many slices of this length, 10 s together. */
export const HISTORY_SLICES = 100;
export const HISTORY_SLICE_MS = 100;

export interface FpsReading {
  readonly fps: number;
  /** Mean frame time in ms over the window. */
  readonly ms: number;
}

export interface FpsMeter {
  /** Records a frame at `now` (ms); returns a reading once per window, else undefined. */
  frame(now: number): FpsReading | undefined;
  /** The longest frame (ms) in each slice of the last 10 s, the oldest first; 0: no frame. */
  history(): number[];
  /**
   * Forgets the last frame, so a time without pictures that ends at `now` (ms) is no frame. The
   * browser can give the next frame an older time than that; such a frame does not count.
   */
  pause(now: number): void;
}

export function createFpsMeter(): FpsMeter {
  // A ring: slice number n is at n % HISTORY_SLICES. Nothing is allocated per frame.
  const slices = new Float64Array(HISTORY_SLICES);
  /** The number of the newest slice. */
  let head = 0;
  let last: number | undefined;
  let start = 0;
  /** The end of the last pause. */
  let resumed = 0;
  let frames = 0;

  /** Empties the slices up to this one. */
  function advance(to: number) {
    for (let n = Math.max(head + 1, to - HISTORY_SLICES + 1); n <= to; n++) {
      slices[n % HISTORY_SLICES] = 0;
    }
    head = to;
  }

  return {
    frame(now) {
      const slice = Math.floor(now / HISTORY_SLICE_MS);
      const before = head;
      advance(slice);
      if (last === undefined) {
        if (now < resumed) return undefined;
        last = start = now;
        frames = 0;
        return undefined;
      }
      // Every slice since the frame before had this frame on the screen.
      const duration = now - last;
      for (
        let n = Math.max(Math.min(before + 1, slice), slice - HISTORY_SLICES + 1);
        n <= slice;
        n++
      ) {
        slices[n % HISTORY_SLICES] = Math.max(slices[n % HISTORY_SLICES] as number, duration);
      }
      last = now;
      frames += 1;
      const elapsed = now - start;
      if (elapsed < FPS_WINDOW_MS) return undefined;
      const reading = { fps: (frames * 1000) / elapsed, ms: elapsed / frames };
      start = now;
      frames = 0;
      return reading;
    },
    history() {
      // Twice the length keeps the index positive in the first 10 s.
      return Array.from(
        { length: HISTORY_SLICES },
        (_, index) => slices[(head + 1 + index) % HISTORY_SLICES] as number,
      );
    },
    pause(now) {
      last = undefined;
      resumed = now;
    },
  };
}
