// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-019: the small steps that build an audio graph: a node with its values, connected to the next
 * one, and a value that glides. `noise` is a loop of white noise.
 */
import { harmonics } from "./buffers";

/** Time constant of parameter changes, in seconds. */
export const SMOOTH = 0.03;

export function createNodes(ctx: BaseAudioContext, noise: AudioBuffer) {
  const now = () => ctx.currentTime;
  // A NaN or infinite value would make setTargetAtTime throw; skip it and keep the last value.
  const set = (param: AudioParam, value: number, smooth = SMOOTH) => {
    if (Number.isFinite(value)) param.setTargetAtTime(value, now(), smooth);
  };
  const gain = (value: number, to: AudioNode) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  /** A gain that feeds a modulation signal into an AudioParam. */
  const depth = (value: number, to: AudioParam) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  const filter = (type: BiquadFilterType, hz: number, q: number, to: AudioNode) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    node.connect(to);
    return node;
  };
  const oscillator = (type: OscillatorType, hz: number, to: AudioNode) => {
    const node = ctx.createOscillator();
    node.type = type;
    node.frequency.value = hz;
    node.connect(to);
    node.start();
    return node;
  };
  const wave = (kind: "growl" | "light", to: AudioNode) => {
    const node = ctx.createOscillator();
    const { real, imag } = harmonics(kind);
    node.setPeriodicWave(ctx.createPeriodicWave(real, imag));
    node.connect(to);
    node.start();
    return node;
  };
  const noiseLoop = (offset: number, to: AudioNode) => {
    const node = ctx.createBufferSource();
    node.buffer = noise;
    node.loop = true;
    node.connect(to);
    node.start(0, offset);
    return node;
  };
  return { now, set, gain, depth, filter, oscillator, wave, noiseLoop };
}

export type Nodes = ReturnType<typeof createNodes>;
