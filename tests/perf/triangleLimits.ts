// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Most triangles per picture of a typical scene on high (REQ-073): the measured mean of the last
 * second plus 10 %. Every pass counts, also the shadows. The scenes had 1.2 to 1.6 million
 * triangles before the game left out the squares that the camera does not see (docs/perf.md).
 * The scenes that are left out here cost as much as one of these, and the full benchmark has them.
 */
export interface TriangleLimit {
  /** Frames that are played, 60 for each second. The airplane needs time to climb. */
  readonly frames: number;
  readonly triangles: number;
}

export const TRIANGLE_LIMITS: Readonly<Record<string, TriangleLimit>> = {
  start: { frames: 60, triangles: 611_393 },
  junction: { frames: 60, triangles: 483_109 },
  forest: { frames: 60, triangles: 449_698 },
  drive50: { frames: 300, triangles: 597_030 },
  planeHigh: { frames: 1200, triangles: 509_369 },
};
