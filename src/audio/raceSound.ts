// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-099: the short tones of a race, made in code; they load after the start. */
import type { OneShots } from "./oneShots";

export type RaceSound = "count" | "go" | "gate" | "missed" | "finish";

/** When each tone begins (s), its pitch at the beginning and at the end (Hz), its peak and length (s). */
type Tone = readonly [at: number, hz: number, endHz: number, peak: number, seconds: number];

const TONES: Readonly<Record<RaceSound, readonly Tone[]>> = {
  count: [[0, 440, 440, 0.25, 0.2]],
  go: [[0, 880, 880, 0.3, 0.5]],
  // Two steps up.
  gate: [
    [0, 659, 659, 0.22, 0.12],
    [0.09, 988, 988, 0.22, 0.25],
  ],
  missed: [[0, 240, 130, 0.35, 0.35]],
  finish: [
    [0, 523, 523, 0.22, 0.15],
    [0.12, 659, 659, 0.22, 0.15],
    [0.24, 784, 784, 0.22, 0.15],
    [0.36, 1047, 1047, 0.28, 0.6],
  ],
};

export const createRaceSounds = (ctx: BaseAudioContext, { thump }: Pick<OneShots, "thump">) =>
  function race(sound: RaceSound): void {
    for (const [at, ...tone] of TONES[sound]) thump(ctx.currentTime + at, ...tone);
  };
