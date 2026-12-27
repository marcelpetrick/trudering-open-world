// SPDX-License-Identifier: GPL-3.0-or-later
// A small audio context for node that works out its samples, so that a test can measure what the
// graph of a sound gives: its peak, its pitch and its end. It knows the nodes that the generated
// sounds use, and like a browser it refuses a value that is not a number and an exponential ramp to 0.
// Not in it: signals that move a parameter, and the smoothing of the edges of saws and squares.
export const RATE = 32_000;

type Kind = "set" | "linear" | "exponential" | "target";
interface Change {
  readonly at: number;
  readonly kind: Kind;
  readonly value: number;
  readonly smooth: number;
}

/** A parameter with the timeline of its changes; `now` is the clock of its context. */
function createParam(first: number, now: () => number) {
  let changes: Change[] = [];
  let [from, since] = [first, 0];
  let goal: Change | undefined;
  const settled = (t: number) =>
    goal ? goal.value + (from - goal.value) * Math.exp((since - t) / goal.smooth) : from;

  function read(t: number): number {
    if (changes.length === 0 && !goal) return from;
    for (let next = changes[0]; next && next.at <= t; next = changes[0]) {
      from = next.kind === "target" ? settled(next.at) : next.value;
      goal = next.kind === "target" ? next : undefined;
      since = next.at;
      changes.shift();
    }
    const next = changes[0];
    if (next?.kind !== "linear" && next?.kind !== "exponential") return settled(t);
    const share = (t - since) / (next.at - since);
    if (next.kind === "linear") return from + (next.value - from) * share;
    return from * (next.value / from) ** share;
  }
  const plan =
    (kind: Kind) =>
    (value: number, at: number, smooth = 1) => {
      if (![value, at, smooth].every(Number.isFinite))
        throw new TypeError(`${kind} ${value} @${at}`);
      if (kind === "exponential" && value === 0) throw new RangeError("exponential ramp to 0");
      const place = changes.filter((change) => change.at <= at).length;
      changes.splice(place, 0, { at, kind, value, smooth });
    };
  return {
    read,
    get value() {
      return read(now());
    },
    set value(value) {
      [from, since, goal] = [value, now(), undefined];
    },
    setValueAtTime: plan("set"),
    linearRampToValueAtTime: plan("linear"),
    exponentialRampToValueAtTime: plan("exponential"),
    setTargetAtTime: plan("target"),
    cancelScheduledValues(at: number) {
      changes = changes.filter((change) => change.at < at);
    },
  };
}

interface Wave {
  readonly table: Float32Array;
}
const TABLE = 4096;
/** The waves of an oscillator over its phase 0 to 1. */
const WAVES: Readonly<Record<string, (phase: number) => number>> = {
  sine: (phase) => Math.sin(2 * Math.PI * phase),
  sawtooth: (phase) => 2 * ((phase + 0.5) % 1) - 1,
  triangle: (phase) => 1 - 4 * Math.abs(((phase + 0.25) % 1) - 0.5),
};

/** b0, b1, b2, a1, a2 of a filter, by the formulas of the Web Audio specification. */
function weights(type: string, hz: number, q: number, db: number): readonly number[] {
  const w = (2 * Math.PI * Math.min(hz, RATE / 2)) / RATE;
  const [sin, cos] = [Math.sin(w), Math.cos(w)];
  const pass = type === "lowpass" || type === "highpass";
  const alpha = sin / (2 * (pass ? 10 ** (q / 20) : q));
  const lift = 10 ** (db / 40);
  const parts: Record<string, readonly number[]> = {
    lowpass: [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, 1 - alpha],
    highpass: [(1 + cos) / 2, -1 - cos, (1 + cos) / 2, 1 + alpha, 1 - alpha],
    bandpass: [alpha, 0, -alpha, 1 + alpha, 1 - alpha],
    peaking: [1 + alpha * lift, -2 * cos, 1 - alpha * lift, 1 + alpha / lift, 1 - alpha / lift],
  };
  const [b0 = 0, b1 = 0, b2 = 0, a0 = 1, a2 = 0] = parts[type] ?? [];
  return [b0 / a0, b1 / a0, b2 / a0, (-2 * cos) / a0, a2 / a0];
}

/** The times of a node that starts and stops. */
interface Times {
  offset: number;
  onended: (() => void) | undefined;
  start(at?: number, offset?: number): void;
  stop(at?: number): void;
  on(t: number): boolean;
  ended(t: number): boolean;
}

interface Joint {
  readonly inputs: Set<Joint>;
  sample(frame: number): number;
}

/** What a test needs of the buffer of a sound. */
interface Samples {
  readonly duration: number;
  readonly sampleRate: number;
  getChannelData(): Float32Array;
}

export function renderContext() {
  let frame = 0;
  const now = () => frame / RATE;
  const param = (value: number) => createParam(value, now);
  const sources = new Set<Times>();

  /** A node: `work` makes a sample from the sum of its inputs. */
  function join<T extends object>(own: T, work: (input: number, t: number) => number) {
    const outputs = new Set<Joint>();
    let [last, done] = [0, -1];
    const joint: Joint = {
      inputs: new Set(),
      sample(at) {
        if (done === at) return last;
        done = at;
        let sum = 0;
        for (const input of joint.inputs) sum += input.sample(at);
        last = work(sum, at / RATE);
        return last;
      },
    };
    return Object.assign(own, joint, {
      connect(to: Joint) {
        outputs.add(to);
        to.inputs.add(joint);
      },
      disconnect() {
        for (const output of outputs) output.inputs.delete(joint);
        outputs.clear();
      },
    });
  }

  function played(ownEnd: () => number): Times {
    let [from, until] = [Infinity, Infinity];
    const times: Times = {
      offset: 0,
      onended: undefined,
      start(at = 0, offset = 0) {
        if (![at, offset].every(Number.isFinite)) throw new TypeError(`start ${at} ${offset}`);
        [from, times.offset] = [Math.max(at, now()), offset];
        sources.add(times);
      },
      stop(at = 0) {
        until = Math.max(at, now());
      },
      on: (t: number) => t >= from && t < until && t - from < ownEnd(),
      ended: (t: number) => t >= until || t - from >= ownEnd(),
    };
    return times;
  }

  const destination = join({}, (input) => input);
  const ctx = {
    sampleRate: RATE,
    destination,
    get currentTime() {
      return now();
    },
    createGain() {
      const gain = param(1);
      return join({ gain }, (input, t) => input * gain.read(t));
    },
    createBiquadFilter() {
      const own = { type: "lowpass", frequency: param(350), Q: param(1), gain: param(0) };
      let [x1, x2, y1, y2] = [0, 0, 0, 0];
      // The pitch may glide; the width and the gain stand still once it sounds.
      let known = NaN;
      let [b0, b1, b2, a1, a2] = [0, 0, 0, 0, 0];
      return join(own, (x, t) => {
        const hz = own.frequency.read(t);
        if (hz !== known) {
          [b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0] = weights(
            own.type,
            hz,
            own.Q.read(t),
            own.gain.read(t),
          );
          known = hz;
        }
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        return y;
      });
    },
    createOscillator() {
      let phase = 0;
      let wave: Wave | undefined;
      const times = played(() => Infinity);
      const own = Object.assign(times, {
        type: "sine",
        frequency: param(440),
        setPeriodicWave(next: Wave) {
          wave = next;
        },
      });
      return join(own, (_, t) => {
        if (!own.on(t)) return 0;
        const value = wave
          ? (wave.table[Math.floor(phase * TABLE)] ?? 0)
          : (WAVES[own.type]?.(phase) ?? NaN);
        phase = (phase + own.frequency.read(t) / RATE) % 1;
        return value;
      });
    },
    createBufferSource() {
      let gone = 0;
      const tape = {
        buffer: undefined as Samples | undefined,
        loop: false,
        playbackRate: param(1),
      };
      const times = played(() =>
        own.loop ? Infinity : (own.buffer?.duration ?? 0) - times.offset,
      );
      const own: typeof tape & typeof times = Object.assign(times, tape);
      return join(own, (_, t) => {
        if (!own.buffer || !own.on(t)) return 0;
        const data = own.buffer.getChannelData();
        const { sampleRate } = own.buffer;
        const place = Math.floor(own.offset * sampleRate + gone + 0.5) % data.length;
        gone += (own.playbackRate.read(t) * sampleRate) / RATE;
        return data[place] ?? 0;
      });
    },
    createBuffer(_: number, length: number, rate: number) {
      const data = new Float32Array(length);
      return {
        ...{ length, duration: length / rate, sampleRate: rate },
        getChannelData: () => data,
        copyToChannel: (from: Float32Array) => {
          data.set(from);
        },
      };
    },
    /** A wave of sines, as loud as 1 at its peak. */
    createPeriodicWave(_: Float32Array, imag: Float32Array): Wave {
      const table = new Float32Array(TABLE).map((__, i) =>
        imag.reduce((sum, share, n) => sum + share * Math.sin((2 * Math.PI * n * i) / TABLE), 0),
      );
      const most = peakOf(table);
      return { table: table.map((value) => value / most) };
    },
  };
  /** Tells the sources that are over. */
  function end() {
    for (const source of sources) {
      if (!source.ended(now())) continue;
      sources.delete(source);
      source.onended?.();
    }
  }
  return {
    ctx: ctx as unknown as BaseAudioContext,
    /** How many nodes play into the output now. */
    joined: () => destination.inputs.size,
    /** How many oscillators and buffers have started and not ended. */
    playing: () => sources.size,
    /** Lets the clock go on, and gives what sounds meanwhile. */
    run: (seconds: number): Float32Array => {
      const heard = new Float32Array(Math.round(seconds * RATE));
      for (let i = 0; i < heard.length; i++) {
        end();
        heard[i] = destination.sample(frame);
        frame++;
      }
      return heard;
    },
    /** Lets the clock go on without working out the sound: quick, for a test of levels and ends. */
    wait: (seconds: number): void => {
      const until = frame + Math.round(seconds * RATE);
      for (; frame < until; frame = Math.min(until, frame + RATE / 1000)) end();
      end();
    },
  };
}

/** The part of a sound between two times (s). */
export const between = (sound: Float32Array, from: number, to: number) =>
  sound.subarray(Math.round(from * RATE), Math.round(to * RATE));

export function peakOf(sound: Float32Array): number {
  let most = 0;
  for (const value of sound) most = Math.max(most, Math.abs(value));
  return most;
}

/** The mean level of a sound (root of the mean square). */
export const levelOf = (sound: Float32Array) =>
  Math.sqrt(sound.reduce((sum, value) => sum + value * value, 0) / sound.length);

/** How strong a pitch is in a sound: 1 for a sine of the level 1. */
export function toneOf(sound: Float32Array, hz: number): number {
  let [re, im] = [0, 0];
  sound.forEach((value, i) => {
    const turn = (2 * Math.PI * hz * i) / RATE;
    re += value * Math.cos(turn);
    im += value * Math.sin(turn);
  });
  return (2 * Math.hypot(re, im)) / sound.length;
}
