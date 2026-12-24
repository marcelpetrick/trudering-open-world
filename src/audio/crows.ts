// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: the crows in an audio graph: single calls of ravens and the quiet flock behind them, cut
 * from recordings (credits.ts). Without the recordings a generated caw plays, and no background.
 * They play into the master volume, so mute and volume count for them too.
 */
import { CALL_PLACES, type CrowSound, type CrowVoice } from "./crowCalls";
import type { SirenRecording } from "./siren";

/** The two sound files on their way, loaded when the player comes near the sports ground. */
export interface CrowRecordings<R = SirenRecording> {
  readonly calls: R;
  readonly flock: R;
}

/** So many calls sound at a time; more are lost in the noise anyway. */
export const MOST_VOICES = 6;
/** Levels of a call beside the player and of the flock in the background. */
const CALL_LEVEL = 0.45;
const FLOCK_LEVEL = 0.12;
/** Time constant of the background (s), and how long it fades before it stops. */
const SMOOTH = 0.4;
const FADE = 8 * SMOOTH;
/** The generated caw: a falling buzz, rough like a voice, through one band. */
const CAW = { from: 430, to: 330, rough: 62, band: 1350, seconds: 0.42 } as const;

export function createCrowSounds(
  ctx: BaseAudioContext,
  output: AudioNode,
  recordings?: CrowRecordings<Pick<SirenRecording, "buffer">>,
) {
  let voices = 0;
  let flock: { source: AudioBufferSourceNode; level: GainNode } | undefined;

  function recorded(buffer: AudioBuffer, { place, rate }: CrowVoice, to: AudioNode) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(to);
    const [start, seconds] = CALL_PLACES[place] as readonly [number, number];
    source.start(ctx.currentTime, start, seconds);
    return [source];
  }

  function generated({ rate }: CrowVoice, to: GainNode) {
    const now = ctx.currentTime;
    const end = now + CAW.seconds / rate;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = CAW.band * rate;
    band.Q.value = 1.6;
    const throat = ctx.createGain();
    throat.gain.value = 0.6;
    band.connect(throat);
    throat.connect(to);
    const buzz = ctx.createOscillator();
    buzz.type = "sawtooth";
    buzz.frequency.setValueAtTime(CAW.from * rate, now);
    buzz.frequency.linearRampToValueAtTime(CAW.to * rate, end);
    buzz.connect(band);
    const rough = ctx.createOscillator();
    rough.type = "square";
    rough.frequency.value = CAW.rough;
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    rough.connect(depth);
    depth.connect(throat.gain);
    for (const source of [buzz, rough]) {
      source.start(now);
      source.stop(end);
    }
    return [buzz, rough];
  }

  function call(voice: CrowVoice) {
    if (voices >= MOST_VOICES) return;
    voices++;
    const level = ctx.createGain();
    level.gain.value = CALL_LEVEL * voice.gain;
    const side = ctx.createStereoPanner();
    side.pan.value = voice.pan;
    level.connect(side);
    side.connect(output);
    const buffer = recordings?.calls.buffer;
    const [first] = buffer ? recorded(buffer, voice, level) : generated(voice, level);
    (first as AudioScheduledSourceNode).onended = () => {
      voices--;
      side.disconnect();
    };
  }

  function background(level: number) {
    const buffer = recordings?.flock.buffer;
    if (level === 0 || !buffer) {
      if (!flock) return;
      flock.level.gain.setTargetAtTime(0, ctx.currentTime, SMOOTH);
      flock.source.stop(ctx.currentTime + FADE);
      flock = undefined;
      return;
    }
    if (!flock) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(output);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.onended = () => gain.disconnect();
      source.start();
      flock = { source, level: gain };
    }
    flock.level.gain.setTargetAtTime(FLOCK_LEVEL * level, ctx.currentTime, SMOOTH);
  }

  return {
    /** Once per frame; undefined while the player is far away. */
    play(sound: CrowSound | undefined): void {
      for (const voice of sound?.calls ?? []) call(voice);
      background(sound?.level ?? 0);
    },
  };
}
