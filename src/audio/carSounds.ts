// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The car's engine, gear lever and handbrake from recordings (REQ-042, credits.ts). Five engine
 * loops are cut to fixed engine speeds by tools/cut_car_sounds.py. They all run at once, each at
 * the rate that gives the wanted speed, so their firing strokes stay in step and two of them can
 * cross-fade without beating. webAudio.ts plays the generated sound until every file is there.
 */
import { rpmFraction, type EngineSpec, type EngineTimbre } from "./engine";
import { createRecording } from "./recording";

/** Sample rate of the loop files. */
export const LOOP_RATE = 16000;
/** Samples of its other end before and after each loop; the browser loops the middle. */
export const LOOP_PAD = 480;

/** name: the rounded engine speed in the file name; length: samples of the loop. */
const loop = (name: number, cycles: number, length: number) => ({
  // The exact engine speed of the file, a little off the rounded one.
  rpm: (cycles * 120 * LOOP_RATE) / length,
  cycles,
  file: `sounds/engine-${name}.wav`,
  seconds: length / LOOP_RATE,
});

/** The loops from idle up, as tools/cut_car_sounds.py cuts them. */
export const ENGINE_LOOPS = [
  loop(930, 7, 14400),
  loop(1800, 15, 16000),
  loop(2700, 23, 16320),
  loop(4050, 34, 16160),
  loop(5250, 44, 16160),
] as const;

export const SHIFT_FILES = [1, 2, 3, 4].map((n) => `sounds/gear-shift-${n}.wav`);
export const HANDBRAKE_FILE = "sounds/handbrake.wav";

/** Level of the loops at full load and the redline, and of the lever sounds. */
const LOOP_GAIN = 0.9;
const SHIFT_GAIN = 0.4;
const HANDBRAKE_GAIN = 0.3;
/** Share of the way between two loop speeds, on a logarithmic scale, where only one sounds. */
const ALONE = 0.2;
/** Between a straight fade and one of equal power: the loops agree only in part. */
const FADE_LAW = 0.7;
/** Time constants of the levels, the pitch and the spin-down after the key is off, in seconds. */
const SMOOTH = 0.03;
const PITCH_SMOOTH = 0.04;
const SPIN_DOWN = 0.35;
/** The nodes stop so many time constants after the fade begins, so without a click. */
const FADES = 8;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The level of each loop at an engine speed: one or two of them sound. */
export function loopGains(rpm: number): number[] {
  return ENGINE_LOOPS.map(({ rpm: own }, i) => {
    const side = rpm > own ? ENGINE_LOOPS[i + 1] : ENGINE_LOOPS[i - 1];
    if (!side) return 1;
    const way = Math.log(rpm / own) / Math.log(side.rpm / own);
    return clamp(1 - (way - ALONE) / (1 - 2 * ALONE)) ** FADE_LAW;
  });
}

/** How a vehicle's engine differs: its pitch, brightness, roughness and gear lever. */
export function engineTimbre(cylinders: number): EngineTimbre {
  // The buggy's twin rattles; the tank's diesel is low and dull.
  if (cylinders <= 2) return { pitch: 1, bright: 1.3, rough: 0.6, lever: 1.15 };
  if (cylinders >= 8) return { pitch: 0.8, bright: 0.3, rough: 0.3, lever: 0.7 };
  return { pitch: 1, bright: 1, rough: 0, lever: 1 };
}

/** What the loops play at an engine speed and load (0 to 1). */
export function loopMix(rpm: number, load: number, spec: EngineSpec) {
  const { pitch, bright, rough, level = 1 } = spec.timbre ?? engineTimbre(spec.cylinders);
  const turning = rpm * pitch;
  const r = rpmFraction(rpm, spec);
  const l = clamp(load);
  return {
    rates: ENGINE_LOOPS.map((each) => turning / each.rpm),
    gains: loopGains(turning),
    // Under load the engine is twice as loud and much brighter than when it only rolls.
    level: level * LOOP_GAIN * (0.5 + 0.5 * l) * (0.6 + 0.4 * r),
    cutoffHz: bright * (900 + 5100 * l + 1500 * r),
    /** Depth and rate of the level flutter of a rough engine, at its crankshaft speed. */
    roughDepth: rough,
    roughHz: rpm / 60,
  };
}

export type LoopMix = ReturnType<typeof loopMix>;

export interface CarBuffers {
  readonly loops: readonly AudioBuffer[];
  readonly shifts: readonly AudioBuffer[];
  readonly handbrake: AudioBuffer;
}

/** The files on their way into the audio graph. They are used only when all of them are there. */
export function createCarRecordings(fetchFile: (file: string) => Promise<ArrayBuffer>) {
  const files = [...ENGINE_LOOPS.map((each) => each.file), ...SHIFT_FILES, HANDBRAKE_FILE];
  const recordings = files.map((file) => createRecording(() => fetchFile(file)));
  let buffers: CarBuffers | undefined;
  return {
    /** Call once. */
    load: () => recordings.forEach((recording) => recording.load()),
    decode: (ctx: BaseAudioContext) => recordings.forEach((recording) => recording.decode(ctx)),
    get buffers(): CarBuffers | undefined {
      if (buffers) return buffers;
      const decoded = recordings.flatMap((recording) => recording.buffer ?? []);
      if (decoded.length < files.length) return undefined;
      const count = ENGINE_LOOPS.length;
      buffers = {
        loops: decoded.slice(0, count),
        shifts: decoded.slice(count, -1),
        handbrake: decoded.at(-1) as AudioBuffer,
      };
      return buffers;
    },
  };
}

export type CarRecordings = ReturnType<typeof createCarRecordings>;

/** The loops in an audio graph. play() once per frame; it holds nodes only while it sounds. */
export function createEngineLoops(ctx: BaseAudioContext, output: AudioNode) {
  const set = (param: AudioParam, value: number, smooth = SMOOTH) =>
    param.setTargetAtTime(value, ctx.currentTime, smooth);
  const gain = (value: number, to: AudioNode | AudioParam) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to as AudioNode);
    return node;
  };

  function start(mix: LoopMix, buffers: CarBuffers) {
    const out = gain(0, output);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = mix.cutoffHz;
    filter.Q.value = 0.5;
    filter.connect(out);
    const flutter = gain(1 - mix.roughDepth / 2, filter);
    const depth = gain(mix.roughDepth / 2, flutter.gain);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = mix.roughHz;
    lfo.connect(depth);
    lfo.start(ctx.currentTime);
    const voices = ENGINE_LOOPS.map(({ seconds }, i) => {
      const level = gain(mix.gains[i] as number, flutter);
      const source = ctx.createBufferSource();
      source.buffer = buffers.loops[i] as AudioBuffer;
      source.loop = true;
      source.loopStart = LOOP_PAD / LOOP_RATE;
      source.loopEnd = source.loopStart + seconds;
      source.playbackRate.value = mix.rates[i] as number;
      source.connect(level);
      // All start together at the same place of a firing stroke, and so they stay in step.
      source.start(ctx.currentTime, source.loopStart);
      // All of them end together.
      source.onended = () => out.disconnect();
      return { source, level };
    });
    return { out, filter, flutter, depth, lfo, voices, rates: mix.rates };
  }

  let playing: ReturnType<typeof start> | undefined;

  return {
    get playing() {
      return playing !== undefined;
    },
    play(mix: LoopMix, buffers: CarBuffers): void {
      playing ??= start(mix, buffers);
      const { out, filter, flutter, depth, lfo, voices } = playing;
      voices.forEach(({ source, level }, i) => {
        set(source.playbackRate, mix.rates[i] as number, PITCH_SMOOTH);
        set(level.gain, mix.gains[i] as number);
      });
      playing.rates = mix.rates;
      set(filter.frequency, mix.cutoffHz);
      set(flutter.gain, 1 - mix.roughDepth / 2);
      set(depth.gain, mix.roughDepth / 2);
      set(lfo.frequency, mix.roughHz, PITCH_SMOOTH);
      set(out.gain, mix.level);
    },
    /** The engine spins down with this time constant (s) and falls silent; then the nodes end. */
    stop(fade = SPIN_DOWN): void {
      if (!playing) return;
      const { out, lfo, voices, rates } = playing;
      const end = ctx.currentTime + FADES * fade;
      set(out.gain, 0, fade);
      voices.forEach(({ source }, i) => {
        set(source.playbackRate, 0.4 * (rates[i] as number), fade);
        source.stop(end);
      });
      lfo.stop(end);
      playing = undefined;
    },
  };
}

/** The gear lever and the handbrake: one short recording for each shift or pull. */
export function createLeverSounds(ctx: BaseAudioContext, output: AudioNode, random: () => number) {
  let last = -1;
  const shot = (buffer: AudioBuffer, level: number, rate: number) => {
    const out = ctx.createGain();
    out.gain.value = level;
    out.connect(output);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(out);
    source.onended = () => out.disconnect();
    source.start(ctx.currentTime);
  };
  return {
    /** One of the lever sounds, never the one of the shift before. */
    shift(buffers: CarBuffers, rate: number): void {
      let next = Math.floor(random() * (buffers.shifts.length - (last < 0 ? 0 : 1)));
      if (last >= 0 && next >= last) next++;
      last = next;
      shot(buffers.shifts[next] as AudioBuffer, SHIFT_GAIN, rate);
    },
    handbrake: (buffers: CarBuffers) => shot(buffers.handbrake, HANDBRAKE_GAIN, 1),
  };
}
