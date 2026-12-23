// SPDX-License-Identifier: GPL-3.0-or-later
export interface ViewportSize {
  width: number;
  height: number;
  aspect: number;
}

/** The highest pixel ratio of the game's picture. */
export const MAX_PIXEL_RATIO = 1.5;

/** Device pixel ratio for the renderer: between 1 and the cap, 1 for bad input. */
export function choosePixelRatio(devicePixelRatio: number, cap: number): number {
  if (!Number.isFinite(devicePixelRatio)) {
    return 1;
  }
  return Math.min(Math.max(devicePixelRatio, 1), cap);
}

/** Whole-pixel canvas size (at least 1 x 1) and its aspect ratio for the camera. */
export function viewportSize(width: number, height: number): ViewportSize {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  return { width: w, height: h, aspect: w / h };
}
