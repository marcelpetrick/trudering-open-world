// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The siren of the police car (REQ-051): a loop cut from a recording (credits.ts). While that is
 * not loaded, or if it cannot load or decode, two tones made in the browser take turns instead.
 * It gets quieter with the distance. Like the horn and the shouts it has no Doppler shift.
 * createSiren plays into the master volume, so mute and volume count for it too.
 */
import { finite } from "./finite";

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
 * The recording on its way from the file to the audio graph. load() fetches the file once the
 * game is ready, decode() waits for the sound to start; either one may come first. The buffer
 * stays undefined until both are done, and for good if the file does not load or decode.
 */
export function createSirenRecording(fetchFile: () => Promise<ArrayBuffer>) {
  let arrive!: (data: Promise<ArrayBuffer>) => void;
  const file = new Promise<ArrayBuffer>((resolve) => (arrive = resolve));
  // Without a file the generated siren plays, so a failure needs no message.
  file.catch(() => undefined);
  let buffer: AudioBuffer | undefined;
  return {
    /** Call once. */
    load: () => arrive(fetchFile()),
    decode(ctx: BaseAudioContext): void {
      file
        .then((data) => ctx.decodeAudioData(data))
        .then(
          (decoded) => (buffer = decoded),
          () => undefined,
        );
    },
    get buffer() {
      return buffer;
    },
  };
}

export type SirenRecording = ReturnType<typeof createSirenRecording>;

/**
 * The siren in an audio graph. Call play() once per frame with the distance to the police car,
 * or with undefined while no siren sounds. It holds nodes only while it is heard. Each time it
 * starts, it takes the recording if that is there, and keeps its voice until it stops.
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
    /** Moves the generated tones on; the recording needs no steps. */
    readonly step: (now: number) => void;
  }
  let playing: Playing | undefined;

  function loop(buffer: AudioBuffer, level: GainNode): Playing {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(level);
    return { source, level, voice: "recording", step: () => undefined };
  }

  function tones(level: GainNode): Playing {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = CUTOFF;
    filter.connect(level);
    const source = ctx.createOscillator();
    source.type = "sawtooth";
    source.frequency.value = SIREN_HZ[0];
    source.connect(filter);
    const since = ctx.currentTime;
    const step = (now: number) =>
      source.frequency.setTargetAtTime(sirenHz(now - since), now, TONE_SMOOTH);
    return { source, level, voice: "generated", step };
  }

  function start(): Playing {
    const level = ctx.createGain();
    level.gain.value = 0;
    level.connect(output);
    const buffer = recording?.buffer;
    const next = buffer ? loop(buffer, level) : tones(level);
    next.source.onended = () => level.disconnect();
    next.source.start();
    return next;
  }

  return {
    play(distance: number | undefined): void {
      const gain = sirenGain(distance);
      if (gain === 0 && !playing) return;
      const now = ctx.currentTime;
      playing ??= start();
      const { source, level, voice, step } = playing;
      if (gain === 0) {
        level.gain.setTargetAtTime(0, now, LEVEL_SMOOTH);
        source.stop(now + FADE);
        playing = undefined;
        return;
      }
      step(now);
      const full = voice === "recording" ? RECORDING_LEVEL : SIREN_LEVEL;
      level.gain.setTargetAtTime(full * gain, now, LEVEL_SMOOTH);
    },
    /** What sounds now; undefined while the siren is silent. */
    get voice(): SirenVoice | undefined {
      return playing?.voice;
    },
  };
}
