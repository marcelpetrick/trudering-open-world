// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: an audio context that writes down every call in its order: which node was made, what it was
// connected to, and each change of a value. Two versions of the sound are equal when their logs are.
import { createHash } from "node:crypto";

/** The last bits of a sine or a power may differ between two versions of the JavaScript engine. */
const short = (value: number) =>
  Number.isFinite(value) ? String(Number(value.toPrecision(9))) : `${value}`;

export function callLog() {
  let lines: string[] = [];
  let time = 0;
  const names = new WeakMap<object, string>();
  const write = (value: unknown): string => {
    if (typeof value === "number") return short(value);
    if (typeof value === "object" && value !== null) return names.get(value) ?? "?";
    return String(value);
  };
  const log = (who: string, what: string, given: readonly unknown[]) =>
    void lines.push(`${who}.${what}(${given.map(write).join(", ")})`);

  function param(name: string) {
    let value = 0;
    const call =
      (what: string) =>
      (...given: unknown[]) => {
        log(name, what, given);
      };
    const made = {
      get value() {
        return value;
      },
      set value(next) {
        value = next;
        log(name, "value =", [next]);
      },
      setTargetAtTime: call("setTargetAtTime"),
      setValueAtTime: call("setValueAtTime"),
      linearRampToValueAtTime: call("linearRampToValueAtTime"),
      exponentialRampToValueAtTime: call("exponentialRampToValueAtTime"),
      cancelScheduledValues: call("cancelScheduledValues"),
    };
    names.set(made, name);
    return made;
  }
  const PARAMS = [
    ...["gain", "frequency", "Q", "pan", "playbackRate", "detune"],
    ...["threshold", "knee", "ratio", "attack", "release"],
  ];
  const PLAIN = ["type", "loop", "loopStart", "loopEnd", "buffer", "curve", "oversample"];
  const CALLS = ["connect", "disconnect", "start", "stop", "setPeriodicWave"];

  let count = 0;
  const made: { onended?: (() => void) | undefined; readonly ends: () => number }[] = [];
  const make = (kind: string) => () => {
    const name = `${kind}${count++}`;
    log("ctx", "create", [name]);
    let end = Infinity;
    const node: Record<string, unknown> = { ends: () => end };
    names.set(node, name);
    for (const each of PARAMS) node[each] = param(`${name}.${each}`);
    for (const each of PLAIN) {
      let value: unknown;
      Object.defineProperty(node, each, {
        get: () => value,
        set(next) {
          value = next;
          log(name, `${each} =`, [next]);
        },
      });
    }
    for (const each of CALLS) {
      node[each] = (...given: unknown[]) => {
        log(name, each, given);
        if (each === "stop") end = (given[0] as number | undefined) ?? time;
      };
    }
    made.push(node as unknown as (typeof made)[number]);
    return node;
  };
  /** A name for something that the graph only passes on, such as a buffer. */
  const named = <T extends object>(name: string, thing: T): T => {
    names.set(thing, name);
    return thing;
  };
  const ctx = {
    get currentTime() {
      return time;
    },
    sampleRate: 1000,
    state: "running",
    destination: named("destination", {}),
    createGain: make("gain"),
    createOscillator: make("oscillator"),
    createBufferSource: make("source"),
    createBiquadFilter: make("filter"),
    createStereoPanner: make("panner"),
    createWaveShaper: make("shaper"),
    createDynamicsCompressor: make("compressor"),
    createPeriodicWave: (real: Float32Array, imag: Float32Array) =>
      named(`wave of ${real.length} ${short(imag[1] ?? 0)}`, {}),
    createBuffer: (_: number, length: number, rate: number) =>
      named(`buffer of ${length}`, {
        ...{ length, duration: length / rate },
        copyToChannel: () => undefined,
      }),
  };
  return {
    ctx: ctx as unknown as BaseAudioContext,
    named,
    /** Lets the clock go on, and tells the nodes that are over. */
    wait: (seconds: number) => {
      time += seconds;
      for (const node of made) {
        if (node.ends() > time || !node.onended) continue;
        const { onended } = node;
        node.onended = undefined;
        onended();
      }
    },
    /** The calls since the last time: how many, and a short sum of all of them. */
    take: () => {
      const text = lines.join("\n");
      const calls = lines.length;
      lines = [];
      return { calls, sum: createHash("sha256").update(text).digest("hex").slice(0, 12), text };
    },
  };
}
