// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The engine, gear lever and handbrake of the vehicles from recordings (REQ-042, credits.ts). Each
 * kind of engine has loops at fixed engine speeds (engineKinds.ts). They all run at once, each at the
 * rate that gives the wanted speed, so their firing strokes stay in step and two of them can
 * cross-fade without beating. webAudio.ts plays the generated sound until the files are there.
 */
import { rpmFraction, type EngineKind, type EngineSpec, type RecordedKind } from "./engine";
import {
  LOOP_RATE,
  RECORDED,
  engineKind,
  recordedRpm,
  timbreOf,
  type EngineLoop,
} from "./engineKinds";
import { createRecording } from "./recording";

/** Samples of its other end before and after each loop; the browser loops the middle. */
export const LOOP_PAD = 480;

export const SHIFT_FILES = [1, 2, 3, 4].map((n) => `sounds/gear-shift-${n}.wav`);
export const HANDBRAKE_FILE = "sounds/handbrake.wav";

/** Level of the loops at full load and the redline, and of the lever sounds. */
const LOOP_GAIN = 0.9;
const SHIFT_GAIN = 0.4;
const HANDBRAKE_GAIN = 0.3;
const RELEASE_GAIN = 0.16;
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
/** One engine takes over from another one with this time constant, in seconds. */
const SWAP = 0.05;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The level of each loop at an engine speed: one or two of them sound. */
export function loopGains(rpm: number, loops: readonly Pick<EngineLoop, "rpm">[]): number[] {
  return loops.map(({ rpm: own }, i) => {
    const side = rpm > own ? loops[i + 1] : loops[i - 1];
    if (!side) return 1;
    const way = Math.log(rpm / own) / Math.log(side.rpm / own);
    return clamp(1 - (way - ALONE) / (1 - 2 * ALONE)) ** FADE_LAW;
  });
}

/** The recordings that a vehicle asks for; the electric motor has none and never plays them. */
const recordedKind = (spec: EngineSpec): RecordedKind => {
  const kind = engineKind(spec);
  return kind === "electric" ? "compact" : kind;
};

/**
 * How loud an engine is at its speed and load. Under load it is twice as loud and much brighter than
 * when it only rolls.
 */
export function loopLevel(rpm: number, load: number, spec: EngineSpec): number {
  const { level = 1 } = timbreOf(spec);
  return level * LOOP_GAIN * (0.5 + 0.5 * clamp(load)) * (0.6 + 0.4 * rpmFraction(rpm, spec));
}

/**
 * What the loops play at an engine speed and load (0 to 1). `kind` is another one than that of the
 * vehicle while its own files are on their way.
 */
export function loopMix(rpm: number, load: number, spec: EngineSpec, kind = recordedKind(spec)) {
  const { pitch, bright, rough } = timbreOf(spec);
  const engine = RECORDED[kind];
  const turning = recordedRpm(rpm, spec, engine) * pitch;
  const r = rpmFraction(rpm, spec);
  const l = clamp(load);
  return {
    kind,
    rates: engine.loops.map((each) => turning / each.rpm),
    gains: loopGains(turning, engine.loops),
    level: loopLevel(rpm, load, spec),
    cutoffHz: bright * (900 + 5100 * l + 1500 * r),
    /** Depth and rate of the level flutter of a rough engine, at its crankshaft speed. */
    roughDepth: rough,
    roughHz: rpm / 60,
  };
}

export type LoopMix = ReturnType<typeof loopMix>;

export interface EngineBuffers {
  readonly kind: RecordedKind;
  readonly loops: readonly AudioBuffer[];
  /** The air that the turbo lets off; only some engines have it. */
  readonly release: AudioBuffer | undefined;
}
export interface LeverBuffers {
  readonly shifts: readonly AudioBuffer[];
  readonly handbrake: AudioBuffer;
}

type FetchFile = (file: string) => Promise<ArrayBuffer>;

/** Files that are used only when all of them are there. */
function createGroup<T>(
  files: readonly string[],
  fetchFile: FetchFile,
  use: (all: AudioBuffer[]) => T,
) {
  const recordings = files.map((file) => createRecording(() => fetchFile(file)));
  let used: T | undefined;
  return {
    load: () => recordings.forEach((recording) => recording.load()),
    decode: (ctx: BaseAudioContext) => recordings.forEach((recording) => recording.decode(ctx)),
    get buffers(): T | undefined {
      if (used) return used;
      const decoded = recordings.flatMap((recording) => recording.buffer ?? []);
      if (decoded.length === files.length) used = use(decoded);
      return used;
    },
  };
}

const engineFiles = (kind: RecordedKind) => {
  const { loops, release } = RECORDED[kind];
  return [...loops.map((loop) => loop.file), ...(release ? [release] : [])];
};
const engineBuffers = (kind: RecordedKind, all: readonly AudioBuffer[]): EngineBuffers => {
  const count = RECORDED[kind].loops.length;
  return { kind, loops: all.slice(0, count), release: all[count] };
};

/**
 * The files on their way into the audio graph. The engine of the red car and the levers come after
 * the start of the game; the other engines only when the player first drives one of them.
 */
export function createCarRecordings(fetchFile: FetchFile) {
  const levers = [...SHIFT_FILES, HANDBRAKE_FILE];
  const first = createGroup([...levers, ...engineFiles("compact")], fetchFile, (all) => ({
    levers: {
      shifts: all.slice(0, SHIFT_FILES.length),
      handbrake: all[SHIFT_FILES.length] as AudioBuffer,
    } satisfies LeverBuffers,
    engine: engineBuffers("compact", all.slice(levers.length)),
  }));
  const others = new Map<RecordedKind, ReturnType<typeof createGroup<EngineBuffers>>>();
  let ready = false;
  let ctx: BaseAudioContext | undefined;
  return {
    /** Call once. */
    load(): void {
      ready = true;
      first.load();
      for (const other of others.values()) other.load();
    },
    decode(context: BaseAudioContext): void {
      ctx = context;
      first.decode(context);
      for (const other of others.values()) other.decode(context);
    },
    /** The player has a vehicle with this engine now. Its files come once, not before load(). */
    ask(kind: EngineKind): void {
      if (kind === "electric" || kind === "compact" || others.has(kind)) return;
      const other = createGroup(engineFiles(kind), fetchFile, (all) => engineBuffers(kind, all));
      others.set(kind, other);
      if (ready) other.load();
      if (ctx) other.decode(ctx);
    },
    /** The recordings of this engine; those of the red car while they are not there. */
    engine: (kind: RecordedKind): EngineBuffers | undefined =>
      others.get(kind)?.buffers ?? first.buffers?.engine,
    get levers(): LeverBuffers | undefined {
      return first.buffers?.levers;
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

  function start(mix: LoopMix, buffers: EngineBuffers) {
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
    const voices = RECORDED[mix.kind].loops.map(({ seconds }, i) => {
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
    return { kind: mix.kind, out, filter, flutter, depth, lfo, voices, rates: mix.rates };
  }

  let playing: ReturnType<typeof start> | undefined;

  /** Fades with this time constant (s) to this share of the engine speed; then the nodes end. */
  function end(fade: number, slower: number): void {
    if (!playing) return;
    const { out, lfo, voices, rates } = playing;
    const at = ctx.currentTime + FADES * fade;
    set(out.gain, 0, fade);
    voices.forEach(({ source }, i) => {
      set(source.playbackRate, slower * (rates[i] as number), fade);
      source.stop(at);
    });
    lfo.stop(at);
    playing = undefined;
  }

  return {
    /** The engine that sounds now. */
    get kind() {
      return playing?.kind;
    },
    /** Plays the loops of `buffers`, which the mix is made for. */
    play(mix: LoopMix, buffers: EngineBuffers): void {
      if (playing?.kind !== mix.kind) end(SWAP, 1);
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
    /** The engine spins down with this time constant (s) and falls silent. */
    stop: (fade = SPIN_DOWN) => end(fade, 0.4),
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
    shift(buffers: LeverBuffers, rate: number): void {
      let next = Math.floor(random() * (buffers.shifts.length - (last < 0 ? 0 : 1)));
      if (last >= 0 && next >= last) next++;
      last = next;
      shot(buffers.shifts[next] as AudioBuffer, SHIFT_GAIN, rate);
    },
    handbrake: (buffers: LeverBuffers) => shot(buffers.handbrake, HANDBRAKE_GAIN, 1),
    /** The turbo lets off its air. */
    release: (buffer: AudioBuffer) => shot(buffer, RELEASE_GAIN, 1),
  };
}
