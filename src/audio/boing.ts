// SPDX-License-Identifier: GPL-3.0-or-later
/** The boing of the pogo stick spring (REQ-047): what webAudio.ts plays on each takeoff. Pure. */
import { finite } from "./finite";
import type { Random } from "./random";

/** A spring twang: a tone that glides up and wobbles while it fades. */
export interface BoingRecipe {
  readonly startHz: number;
  readonly endHz: number;
  /** Seconds of the upward glide from startHz to endHz. */
  readonly glide: number;
  /** Rate and depth (Hz) of the wobble of the pitch. */
  readonly wobbleHz: number;
  readonly wobbleDepth: number;
  /** Decay time in seconds and peak level. */
  readonly decay: number;
  readonly gain: number;
}

/** The hop and the full jump, in metres, as in src/pogo/physics.ts. */
const HOP = 0.5;
const BIG = 2.5;

/**
 * The boing of a takeoff to this jump height (m): the higher, the deeper, longer and louder.
 * A height that is not finite counts as the hop; the pitch varies by up to ±4 %.
 */
export function boingRecipe(height: number, random: Random): BoingRecipe {
  const strength = Math.min(1, Math.max(0, (finite(height, HOP) - HOP) / (BIG - HOP)));
  const startHz = 190 * (1 - 0.25 * strength) * (1 + 0.08 * (random() - 0.5));
  const endHz = startHz * 2.4;
  return {
    startHz,
    endHz,
    glide: 0.05,
    wobbleHz: 16,
    wobbleDepth: 0.08 * endHz,
    decay: 0.22 + 0.28 * strength,
    gain: 0.16 + 0.16 * strength,
  };
}
