// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-090, REQ-093: the sounds of riding: the doors and the air brake of the bus, and the bell of the
 * bicycle, which also clinks over a bump. All made in code; they load after the start.
 * The game does not call them yet: that comes with the bus (REQ-090) and the bicycle (REQ-093).
 */
import type { OneShots } from "./oneShots";

export type RideSound = "doors" | "airBrake" | "bump";

/** Two groups of seven quick strokes, as a thumb gives them: "ring-ring". */
const GROUPS = [0, 0.42];
const STROKES = 7;
const STROKE = 0.034;

/** The bell: the tones of a small bar of metal, their shares, and how soon each is gone (s). */
export const BELL = {
  tones: [
    { hz: 2093, share: 1, gone: 0.55 },
    { hz: 5777, share: 0.45, gone: 0.25 },
    { hz: 11302, share: 0.18, gone: 0.12 },
  ],
  strokes: GROUPS.flatMap((from) => Array.from({ length: STROKES }, (_, i) => from + i * STROKE)),
  level: 0.3,
} as const;
/** A bump of the wheel touches the bell only a little. */
const BUMP = 0.4;
/** A stroke swells within this time (s). After `gone` a tone is 60 dB quieter: so many e-folds. */
const STRIKE = 0.003;
const FOLDS = Math.log(1000);

/** Rings the bell at the times of the strokes (s from now), and gives its three tones. */
export function ringBell(
  ctx: BaseAudioContext,
  output: AudioNode,
  strokes: readonly number[],
  level: number,
): OscillatorNode[] {
  const now = ctx.currentTime;
  const last = now + Math.max(...strokes);
  const bell = ctx.createGain();
  bell.gain.value = BELL.level * level;
  bell.connect(output);
  const tones = BELL.tones.map(({ hz, share, gone }) => {
    const loud = ctx.createGain();
    loud.gain.value = 0;
    loud.connect(bell);
    for (const at of strokes) {
      loud.gain.setTargetAtTime(share, now + at, STRIKE / 5);
      loud.gain.setTargetAtTime(0, now + at + STRIKE, gone / FOLDS);
    }
    const tone = ctx.createOscillator();
    tone.frequency.value = hz;
    tone.connect(loud);
    tone.start(now);
    tone.stop(last + gone);
    return tone;
  });
  // The lowest tone is the last one.
  (tones[0] as OscillatorNode).onended = () => {
    bell.disconnect();
  };
  return tones;
}

/** Air fades slowly: a tenth of a hiss is left after 0.45 s (doors) and 0.35 s (brake). */
export function createRideSounds(
  ctx: BaseAudioContext,
  output: AudioNode,
  { burst, thump }: OneShots,
) {
  const sounds: Readonly<Record<RideSound, (now: number) => void>> = {
    // The air lets the leaves go, and they meet their stop.
    doors: (now) => {
      burst(now, "bandpass", 1800, 1.2, 0.1, 0.02, 1.1, [700, 0.45]);
      thump(now + 0.45, 90, 70, 0.3, 0.05);
    },
    airBrake: (now) => {
      burst(now, "highpass", 2500, 0.7, 0.08, 0.01, 0.9);
    },
    bump: () => {
      ringBell(ctx, output, [0], BUMP);
    },
  };
  return {
    play(sound: RideSound): void {
      sounds[sound](ctx.currentTime);
    },
  };
}
