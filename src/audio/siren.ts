// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The siren of the police car (REQ-051): a loop cut from a recording (credits.ts). While that is
 * not loaded, or if it cannot load or decode, two tones made in the browser take turns instead.
 * It gets quieter with the distance. Like the shouts it has no Doppler shift. In a chase with more
 * cars the second nearest one is heard too. It runs a little slower and at another place of its tones,
 * so the two never go together.
 * createSiren plays into the master volume, so mute and volume count for it too.
 */
import { finite } from "./finite";
import { createRecording, type Recording } from "./recording";

export { createRecording as createSirenRecording };
export type SirenRecording = Recording;

/** What sounds: the loop of the recording or the generated tones. */
export type SirenVoice = "recording" | "generated";

/** The two generated tones in Hz, and how long each one lasts in seconds. */
export const SIREN_HZ = [440, 585] as const;
export const SIREN_TONE = 0.75;
/** Full level up to this distance, silence from SIREN_FAR on, in metres. */
export const SIREN_NEAR = 25;
export const SIREN_FAR = 400;
/** Level of the generated tones next to the police car, a little below a traffic car's horn. */
export const SIREN_LEVEL = 0.2;
/** The same loudness for the recording, which has a lower level (A-weighted, measured). */
export const RECORDING_LEVEL = 0.5;
/** The second car: its level, how far (s) its tones are behind the first, and its speed and pitch. */
const SECOND = { level: 0.6, behind: 0.7, rate: 0.97 } as const;
/** Both together are at most so many times as loud as one car beside the player. */
const MOST = 1.3;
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
 * The siren in an audio graph. Call play() once per frame with the distances to the police cars, the
 * nearest first, or with undefined while no siren sounds. It holds nodes only while it is heard. Each
 * time a voice starts, it takes the recording if that is there, and keeps it until it stops.
 */
export function createSiren(
  ctx: BaseAudioContext,
  output: AudioNode,
  recording?: Pick<SirenRecording, "buffer">,
) {
  interface Playing {
    readonly source: AudioScheduledSourceNode;
    readonly level: GainNode;
    readonly voice: SirenVoice;
    /** The place in the tones (s) at a time. */
    readonly place: (now: number) => number;
    /** Moves the generated tones on; the recording needs no steps. */
    readonly step: (now: number) => void;
  }
  /** The nearest car, and the second one. */
  let first: Playing | undefined;
  let second: Playing | undefined;

  /** A voice that begins at a place of the tones (s), with its speed and pitch. */
  function start(from: number, rate: number): Playing {
    const since = ctx.currentTime;
    const place = (now: number) => from + rate * (now - since);
    const level = ctx.createGain();
    level.gain.value = 0;
    level.connect(output);
    const free = () => {
      level.disconnect();
    };
    const buffer = recording?.buffer;
    if (buffer) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = rate;
      source.connect(level);
      source.onended = free;
      source.start(0, from % buffer.duration);
      return { source, level, voice: "recording", place, step: () => undefined };
    }
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = CUTOFF;
    filter.connect(level);
    const source = ctx.createOscillator();
    source.type = "sawtooth";
    source.frequency.value = rate * SIREN_HZ[0];
    source.connect(filter);
    source.onended = free;
    source.start();
    const step = (now: number) =>
      source.frequency.setTargetAtTime(rate * sirenHz(place(now)), now, TONE_SMOOTH);
    return { source, level, voice: "generated", place, step };
  }

  /** Gives a voice its level; a silent one ends. Returns what sounds then. */
  function follow(playing: Playing | undefined, gain: number, begin: () => Playing) {
    if (gain === 0 && !playing) return undefined;
    const now = ctx.currentTime;
    const { source, level, voice, step } = (playing ??= begin());
    if (gain === 0) {
      level.gain.setTargetAtTime(0, now, LEVEL_SMOOTH);
      source.stop(now + FADE);
      return undefined;
    }
    step(now);
    const full = voice === "recording" ? RECORDING_LEVEL : SIREN_LEVEL;
    level.gain.setTargetAtTime(full * gain, now, LEVEL_SMOOTH);
    return playing;
  }

  return {
    play(...[nearest, next]: readonly (number | undefined)[]): void {
      const near = sirenGain(nearest);
      first = follow(first, near, () => start(0, 1));
      const place = first?.place(ctx.currentTime) ?? 0;
      const beside = Math.min(SECOND.level * sirenGain(next), MOST - near);
      second = follow(second, beside, () => start(place + SECOND.behind, SECOND.rate));
    },
    /** What sounds now; undefined while the siren is silent. */
    get voice(): SirenVoice | undefined {
      return first?.voice;
    },
  };
}
