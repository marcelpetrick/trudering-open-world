// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: what is loud and over at once: a crash, a horn or a shot. `game.dangers()` does not have it,
 * but the sound counts it, also while it is muted (src/audio/facade.ts).
 */
import type { AudioStats } from "../audio/facade";

export type LoudStats = Pick<AudioStats, "impacts" | "ownHorns" | "bursts" | "lastBurst">;

/** Tells after each step where it was loud since the last call. */
export function createNoises(last: LoudStats) {
  return (now: LoudStats) => {
    const shot = now.bursts > last.bursts && now.lastBurst === "shot";
    const loud = {
      /** The vehicle of the player hit something, also without them. */
      vehicle: now.impacts > last.impacts,
      player: now.ownHorns > last.ownHorns || shot,
    };
    last = now;
    return loud;
  };
}
