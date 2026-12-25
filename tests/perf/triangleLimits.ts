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
  start: { frames: 60, triangles: 644_376 },
  junction: { frames: 60, triangles: 488_391 },
  forest: { frames: 60, triangles: 521_267 },
  drive50: { frames: 300, triangles: 629_341 },
  planeHigh: { frames: 1200, triangles: 462_016 },
};
