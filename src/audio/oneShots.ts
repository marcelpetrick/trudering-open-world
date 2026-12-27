// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-019: the two short voices that most of the made sounds consist of: a burst of noise in a band and
 * a tone that glides. Each frees its nodes at its end. The late sounds share those of webAudio.ts.
 */
import { SILENT, hitEnvelope } from "./buffers";
import type { Random } from "./random";

export function createOneShots(
  ctx: BaseAudioContext,
  output: AudioNode,
  noise: AudioBuffer,
  random: Random,
) {
  /** A percussive envelope on a gain, starting at the time at; gives the time of its end. */
  function hit(param: AudioParam, at: number, peak: number, attack: number, decay: number) {
    const [[t0, v0], [t1, v1], [t2, v2]] = hitEnvelope(peak, attack, decay);
    param.setValueAtTime(v0, at + t0);
    param.exponentialRampToValueAtTime(v1, at + t1);
    param.exponentialRampToValueAtTime(v2, at + t2);
    return at + t2;
  }
  const quiet = () => {
    const envelope = ctx.createGain();
    envelope.gain.value = SILENT;
    envelope.connect(output);
    return envelope;
  };
  /** Stops a source at the end of its envelope and frees both. */
  function finish(source: AudioScheduledSourceNode, envelope: GainNode, end: number) {
    source.stop(end + 0.02);
    source.onended = () => {
      envelope.disconnect();
    };
  }
  return {
    hit,
    /** A filtered noise burst; with a sweep its band moves to another pitch (Hz) in some seconds. */
    burst: (
      at: number,
      type: BiquadFilterType,
      hz: number,
      q: number,
      peak: number,
      attack: number,
      decay: number,
      sweep?: readonly [hz: number, seconds: number],
    ): void => {
      const envelope = quiet();
      const band = ctx.createBiquadFilter();
      band.type = type;
      band.frequency.value = hz;
      band.Q.value = q;
      if (sweep) {
        band.frequency.setValueAtTime(hz, at);
        band.frequency.exponentialRampToValueAtTime(sweep[0], at + sweep[1]);
      }
      band.connect(envelope);
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      source.connect(band);
      source.start(at, random() * noise.duration);
      finish(source, envelope, hit(envelope.gain, at, peak, attack, decay));
    },
    /** A sine thump whose pitch goes from hz to endHz. */
    thump: (at: number, hz: number, endHz: number, peak: number, decay: number): void => {
      const envelope = quiet();
      const source = ctx.createOscillator();
      source.frequency.setValueAtTime(hz, at);
      source.frequency.exponentialRampToValueAtTime(endHz, at + decay);
      source.connect(envelope);
      source.start(at);
      finish(source, envelope, hit(envelope.gain, at, peak, 0.003, decay));
    },
  };
}

export type OneShots = ReturnType<typeof createOneShots>;
