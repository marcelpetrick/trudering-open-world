// SPDX-License-Identifier: GPL-3.0-or-later

/** Share of a slow frame, and the most that a frame gives (ms). */
const SHARE = 0.1;
const MOST = 500;

/**
 * Says until when a frame may work on something that takes many frames (ms). A frame gives `least`
 * milliseconds, and more when two frames in a row are slow: it is not seen there, and the work ends
 * in a useful time. A single long gap is a pause, not a slow frame.
 */
export function createBudget(now: () => number, least: number): () => number {
  let last = now();
  let before = 0;
  return () => {
    const time = now();
    const gap = time - last;
    const slow = Math.min(gap, before);
    last = time;
    before = gap;
    return time + Math.min(Math.max(slow * SHARE, least), MOST);
  };
}
