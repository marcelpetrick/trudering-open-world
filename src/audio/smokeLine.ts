// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088, CR-08: the driver who smokes says "erstmal eene rochn", in German for every player. The
 * words are one recording (credits.ts). It plays from its first to its last sample, so another file
 * can take its place. While it is not there, the driver talks without words (talkSound.ts).
 */
import type { Recording } from "./recording";

/** The level beside the player: the words are louder than talk without words, to be understood. */
const LEVEL = 0.35;
/** A line that is cut off fades this long (s), so it does not click. */
const FADE = 0.03;

export type SmokeVoice = "recording" | "generated";

export function createSmokeLine(
  ctx: BaseAudioContext,
  output: AudioNode,
  recording?: Pick<Recording, "buffer">,
) {
  let now: { readonly source: AudioBufferSourceNode; readonly mouth: GainNode } | undefined;
  let voice: SmokeVoice | undefined;

  /** The line is cut off, or nobody may hear it any more. */
  function stop(): void {
    if (!now) return;
    const { source, mouth } = now;
    now = undefined;
    const at = ctx.currentTime;
    mouth.gain.setValueAtTime(mouth.gain.value, at);
    mouth.gain.linearRampToValueAtTime(0, at + FADE);
    source.stop(at + FADE);
  }

  return {
    stop,
    /** Says the line at a level 0..1. False without the recording: then nothing sounds. */
    play(level: number): boolean {
      const buffer = recording?.buffer;
      voice = buffer ? "recording" : "generated";
      if (!buffer) return false;
      stop();
      const mouth = ctx.createGain();
      mouth.gain.value = LEVEL * level;
      mouth.connect(output);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(mouth);
      const mine = { source, mouth };
      source.onended = () => {
        mouth.disconnect();
        if (now === mine) now = undefined;
      };
      source.start();
      now = mine;
      return true;
    },
    /** How the last line sounded; undefined before the first one. For the test view. */
    get voice(): SmokeVoice | undefined {
      return voice;
    },
  };
}

export type SmokeLine = ReturnType<typeof createSmokeLine>;
