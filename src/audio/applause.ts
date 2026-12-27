// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-067: a crowd that claps and cheers, all made in code. It loads after the start.
 * Each jump over a ramp starts it (src/car/rampCheers.ts).
 */
import { createRandom, type Random } from "./random";

/** The crowd is silent again after so many seconds; it is at full level from SWELL to FULL. */
export const CROWD_SECONDS = 2.8;
const SWELL = 0.08;
const FULL = 1.5;
/** The highest level of the crowd in the master volume. */
const LEVEL = 0.28;
const PEOPLE = 24;
/** Samples a second of the claps: they are dull, and fewer samples are ready sooner. */
const CLAP_RATE = 16_000;
/**
 * REQ-073: the claps take 20 to 40 ms in all. So they are made in slices that end with the first step
 * after so many ms, and the pause (ms) after a slice is longer than a picture.
 */
const SLICE = 2;
const PAUSE = 17;
/** So many steps at most in a slice: some browsers round their clock to a whole picture. */
const STEPS = 20;
/** So many samples at most are looked at in one step after the claps. */
const BLOCK = 2000;
/** Seconds in which a clap swells, and the width of its ring. */
const CLAP_ATTACK = 0.001;
const CLAP_Q = 2;
/** The voices: the lowest and the highest pitch (Hz), how it moves, and the vowel they share. */
const VOICES = {
  count: 6,
  low: 190,
  high: 420,
  rise: 1.25,
  fall: 0.85,
  up: 0.35,
  down: 1.6,
} as const;
const VOWEL = [
  [800, 5],
  [1200, 7],
] as const;
const CHEER_LEVEL = 1.3;
const MURMUR = { hz: 900, q: 0.5, level: 0.12 } as const;
/** Seconds in which a crowd ends that makes room for the next one. */
const CUT = 0.06;
/** The engine and the wind go back to this level at the loudest crowd, in so many seconds, and return after a while. */
const DUCK = { level: 0.6, down: 0.1, until: 2.2, up: 0.5 } as const;

/** One clap: when (s), the pitch of the hands (Hz), and how fast it dies away (s). */
export interface Clap {
  readonly at: number;
  readonly hz: number;
  readonly decay: number;
}

/** The claps of all people, one person after the other. Nobody keeps time exactly. */
export function clapsOf(random: Random): Clap[] {
  const claps: Clap[] = [];
  for (let person = 0; person < PEOPLE; person++) {
    const beat = 1 / (3.5 + 1.5 * random());
    for (let at = 0.35 * random(); at < CROWD_SECONDS; at += beat * (0.88 + 0.24 * random())) {
      claps.push({ at, hz: 1000 + 1400 * random(), decay: 0.012 + 0.013 * random() });
    }
  }
  return claps;
}

/** The claps as samples; the loudest one reaches 1. Each step makes one clap or a block. */
export function* clapSamples(
  rate: number,
  random: Random,
): Generator<undefined, Float32Array<ArrayBuffer>> {
  const samples = new Float32Array(Math.round(CROWD_SECONDS * rate));
  for (const { at, hz, decay } of clapsOf(random)) {
    // A short noise through a resonator (a band-pass of the Audio EQ Cookbook).
    const turn = (2 * Math.PI * hz) / rate;
    const alpha = Math.sin(turn) / (2 * CLAP_Q);
    const start = Math.round(at * rate);
    const push = alpha / (1 + alpha);
    const ring = (2 * Math.cos(turn)) / (1 + alpha);
    const damp = (alpha - 1) / (1 + alpha);
    const swell = CLAP_ATTACK * rate;
    const fade = Math.exp(-1 / (decay * rate));
    const end = Math.min(samples.length, start + Math.round(4 * decay * rate));
    // One variable for each value: this runs 300,000 times.
    let [level, x1, x2, y1, y2] = [1, 0, 0, 0, 0];
    for (let i = start; i < end; i++) {
      const x = (2 * random() - 1) * level * Math.min(1, (i - start) / swell);
      const y = push * (x - x2) + ring * y1 + damp * y2;
      level *= fade;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      (samples[i] as number) += y;
    }
    yield;
  }
  let loudest = 1e-6;
  for (let i = 0; i < samples.length; i++) {
    if (i % BLOCK === 0) yield;
    loudest = Math.max(loudest, Math.abs(samples[i] as number));
  }
  for (let i = 0; i < samples.length; i++) {
    if (i % BLOCK === 0) yield;
    (samples[i] as number) /= loudest;
  }
  return samples;
}

/** The crowd in an audio graph. `ducked` is the level of what goes back while it cheers. */
export function createApplause(
  ctx: BaseAudioContext,
  output: AudioNode,
  noise: AudioBuffer,
  random: Random,
  ducked: AudioParam,
) {
  // Silent until its samples are there, less than a second later: a crowd before that only cheers.
  const claps = ctx.createBuffer(1, Math.round(CROWD_SECONDS * CLAP_RATE), CLAP_RATE);
  // Its own chance, so that the other sounds between two slices do not change it.
  const work = clapSamples(CLAP_RATE, createRandom(2 ** 32 * random()));
  function slice() {
    const until = performance.now() + SLICE;
    let step = work.next();
    for (let steps = 1; !step.done && steps < STEPS && performance.now() < until; steps++)
      step = work.next();
    if (step.done) claps.copyToChannel(step.value, 0);
    else setTimeout(slice, PAUSE);
  }
  setTimeout(slice, PAUSE);

  interface Crowd {
    readonly fade: GainNode;
    readonly sources: readonly AudioScheduledSourceNode[];
  }
  let playing: Crowd | undefined;

  const gain = (value: number, to: AudioNode) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  const band = (hz: number, q: number, to: AudioNode) => {
    const node = ctx.createBiquadFilter();
    node.type = "bandpass";
    node.frequency.value = hz;
    node.Q.value = q;
    node.connect(to);
    return node;
  };
  const recording = (buffer: AudioBuffer, loop: boolean, to: AudioNode) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.connect(to);
    return source;
  };
  function voice(index: number, now: number, to: AudioNode) {
    const { count, low, high, rise, fall, up, down } = VOICES;
    const hz = low + ((high - low) * (index + random())) / count;
    const source = ctx.createOscillator();
    source.type = "sawtooth";
    source.frequency.setValueAtTime(hz, now);
    source.frequency.linearRampToValueAtTime(rise * hz, now + up);
    source.frequency.linearRampToValueAtTime(rise * fall * hz, now + down);
    source.connect(to);
    return source;
  }

  function cut(now: number) {
    if (!playing) return;
    const { fade, sources } = playing;
    fade.gain.setValueAtTime(1, now);
    fade.gain.linearRampToValueAtTime(0, now + CUT);
    for (const source of sources) source.stop(now + CUT);
    playing = undefined;
  }

  return {
    /** A new jump: the crowd cheers from the beginning, at a share (0 to 1) of its level. */
    play(share = 1): void {
      const now = ctx.currentTime;
      cut(now);
      const fade = gain(1, output);
      const level = gain(0, fade);
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(share * LEVEL, now + SWELL);
      level.gain.setValueAtTime(share * LEVEL, now + FULL);
      level.gain.linearRampToValueAtTime(0, now + CROWD_SECONDS);
      const murmur = band(MURMUR.hz, MURMUR.q, gain(MURMUR.level, level));
      const throat = gain(1 / VOICES.count, level);
      const vowel = VOWEL.map(([hz, q]) => band(hz, q, gain(CHEER_LEVEL, throat)));
      const mouth = gain(1, vowel[0] as BiquadFilterNode);
      mouth.connect(vowel[1] as BiquadFilterNode);
      const sources = [
        recording(claps, false, level),
        recording(noise, true, murmur),
        ...Array.from({ length: VOICES.count }, (_, i) => voice(i, now, mouth)),
      ];
      const crowd = { fade, sources };
      for (const source of sources) {
        source.start(now);
        source.stop(now + CROWD_SECONDS);
        // All end together; disconnecting again is harmless.
        source.onended = () => {
          fade.disconnect();
          if (playing === crowd) playing = undefined;
        };
      }
      playing = crowd;
      ducked.cancelScheduledValues(now);
      ducked.setTargetAtTime(1 - share * (1 - DUCK.level), now, DUCK.down / 3);
      ducked.setTargetAtTime(1, now + DUCK.until, DUCK.up / 3);
    },
    /** Ends the crowd at once (mute, hidden page); it does not begin again by itself. */
    stop(): void {
      if (!playing) return;
      const now = ctx.currentTime;
      cut(now);
      ducked.cancelScheduledValues(now);
      ducked.setTargetAtTime(1, now, CUT / 3);
    },
  };
}
