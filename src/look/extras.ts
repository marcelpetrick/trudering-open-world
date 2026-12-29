// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: what high quality pays for out of the time that the owner gave the light (D-035). Each
 * line is one part. To see what a part costs, set it to its second value, build and measure
 * (docs/perf.md, "The time that the light may take"). Low quality has none of them.
 */
export interface Extras {
  /** Cars and people cast a shadow of the sun. Off: they have only the dark contact. */
  readonly crowdShadows: boolean;
  /** Fences and hedges cast a shadow near the player. */
  readonly barrierShadows: boolean;
  /** Reads of the far shadow map for each pixel: 4 for soft edges, 1 for steps of its pixels. */
  readonly farReads: 1 | 4;
  /** Pixels along an edge of the far shadow map: 2048 or 1536. */
  readonly farPixels: number;
  /** Pixels along an edge of the map of what moves: 2048 or 1024. */
  readonly moverPixels: number;
}

export const EXTRAS: Extras = {
  crowdShadows: true,
  barrierShadows: true,
  farReads: 4,
  farPixels: 2048,
  moverPixels: 2048,
};
