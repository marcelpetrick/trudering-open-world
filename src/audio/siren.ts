// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The siren of the police car (REQ-051): two tones that take turns, made in the browser like the
 * other sounds. It gets quieter with the distance. Like the horn and the shouts it has no Doppler
 * shift. createSiren plays into the master volume, so mute and volume count for it too.
 */
import { finite } from "./finite";

/** The two tones in Hz, and how long each one lasts in seconds. */
export const SIREN_HZ = [440, 585] as const;
export const SIREN_TONE = 0.75;
/** Full level up to this distance, silence from SIREN_FAR on, in metres. */
export const SIREN_NEAR = 25;
export const SIREN_FAR = 400;
/** Level next to the police car, a little below the horn of a traffic car. */
export const SIREN_LEVEL = 0.2;
/** The oscillator has a buzzing sawtooth; the filter takes the sharpest edge off it. */
const CUTOFF = 1800;
/** Time constants of the tone and the level, in seconds. */
const TONE_SMOOTH = 0.008;
const LEVEL_SMOOTH = 0.05;
/** The nodes stop this long after the fade begins: eight time constants, so without a click. */
const FADE = 8 * LEVEL_SMOOTH;

/** The tone at a time since the siren began, in Hz. */
export function sirenHz(seconds: number): number {
  const turn = Math.floor(Math.max(0, finite(seconds)) / SIREN_TONE);
  return turn % 2 === 0 ? SIREN_HZ[0] : SIREN_HZ[1];
}

/** Level 0..1 at a distance in metres; 0 without a siren. It reaches 0 without a step. */
export function sirenGain(distance: number | undefined): number {
  if (distance === undefined || !(distance < SIREN_FAR)) return 0;
  const rest = SIREN_NEAR / SIREN_FAR;
  return (SIREN_NEAR / Math.max(distance, SIREN_NEAR) - rest) / (1 - rest);
}

/**
 * The siren in an audio graph. Call the result once per frame with the distance to the police
 * car, or with undefined while no siren sounds. It holds nodes only while it is heard.
 */
export function createSiren(ctx: BaseAudioContext, output: AudioNode) {
  let playing: { tone: OscillatorNode; level: GainNode; since: number } | undefined;

  function start() {
    const level = ctx.createGain();
    level.gain.value = 0;
    level.connect(output);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = CUTOFF;
    filter.connect(level);
    const tone = ctx.createOscillator();
    tone.type = "sawtooth";
    tone.frequency.value = SIREN_HZ[0];
    tone.connect(filter);
    tone.onended = () => level.disconnect();
    tone.start();
    return { tone, level, since: ctx.currentTime };
  }

  return (distance: number | undefined): void => {
    const gain = sirenGain(distance);
    if (gain === 0 && !playing) return;
    const now = ctx.currentTime;
    playing ??= start();
    const { tone, level, since } = playing;
    if (gain === 0) {
      level.gain.setTargetAtTime(0, now, LEVEL_SMOOTH);
      tone.stop(now + FADE);
      playing = undefined;
      return;
    }
    tone.frequency.setTargetAtTime(sirenHz(now - since), now, TONE_SMOOTH);
    level.gain.setTargetAtTime(SIREN_LEVEL * gain, now, LEVEL_SMOOTH);
  };
}
