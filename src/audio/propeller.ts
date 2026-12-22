// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The propeller of the toy airplane (REQ-057): a soft hum of two tones through a low-pass, made in
 * the browser. More power sounds a little higher, brighter and louder. It plays into the master
 * volume, so mute and volume count for it too.
 */
import { finite } from "./finite";

/** Pitch of the blades in Hz without power, and what full power adds. */
const LOW_HZ = 62;
const POWER_HZ = 58;
/** The second tone is a little off the octave, which makes the hum flutter slowly. */
const OCTAVE = 2.02;
const OCTAVE_LEVEL = 0.35;
const LOW_CUTOFF = 260;
const POWER_CUTOFF = 420;
/** Level at full power: well below the siren and a traffic horn. */
const LEVEL = 0.07;
/** Time constant of all changes, in seconds; the nodes stop eight of them after the end. */
const SMOOTH = 0.09;
const FADE = 8 * SMOOTH;

/** Loudness 0 to 1 at a power 0 to 1; 0 without a plane. */
export function propellerLevel(power: number | undefined): number {
  if (power === undefined || Number.isNaN(power)) return 0;
  return 0.45 + 0.55 * Math.min(1, Math.max(0, power));
}

export function propellerVoice(power: number) {
  const effort = Math.min(1, Math.max(0, finite(power)));
  return {
    hz: LOW_HZ + POWER_HZ * effort,
    cutoff: LOW_CUTOFF + POWER_CUTOFF * effort,
    gain: LEVEL * propellerLevel(effort),
  };
}

/** The hum in an audio graph. Call play() once per frame, with undefined while nothing flies. */
export function createPropeller(ctx: BaseAudioContext, output: AudioNode) {
  function start() {
    const level = ctx.createGain();
    level.gain.value = 0;
    level.connect(output);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.connect(level);
    const second = ctx.createGain();
    second.gain.value = OCTAVE_LEVEL;
    second.connect(filter);
    const low = ctx.createOscillator();
    low.type = "sawtooth";
    low.connect(filter);
    const high = ctx.createOscillator();
    high.type = "triangle";
    high.connect(second);
    low.onended = () => level.disconnect();
    low.start();
    high.start();
    return { level, filter, low, high };
  }
  let playing: ReturnType<typeof start> | undefined;

  return {
    play(power: number | undefined): void {
      const now = ctx.currentTime;
      if (power === undefined) {
        if (!playing) return;
        const { level, low, high } = playing;
        level.gain.setTargetAtTime(0, now, SMOOTH);
        low.stop(now + FADE);
        high.stop(now + FADE);
        playing = undefined;
        return;
      }
      playing ??= start();
      const { hz, cutoff, gain } = propellerVoice(power);
      playing.low.frequency.setTargetAtTime(hz, now, SMOOTH);
      playing.high.frequency.setTargetAtTime(OCTAVE * hz, now, SMOOTH);
      playing.filter.frequency.setTargetAtTime(cutoff, now, SMOOTH);
      playing.level.gain.setTargetAtTime(gain, now, SMOOTH);
    },
  };
}
