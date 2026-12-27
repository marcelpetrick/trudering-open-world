// SPDX-License-Identifier: GPL-3.0-or-later
// An audio graph without sound: every node it made, with what was called on it.
import { vi } from "vitest";

/** With `follows` a parameter is at once where it is told to go, so a test can read the levels. */
export function fakeContext({ follows = false } = {}) {
  const param = () => {
    const made = {
      value: 0,
      setTargetAtTime: vi.fn((value: number) => {
        if (follows) made.value = value;
      }),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    };
    return made;
  };
  const node = () => ({
    type: "",
    loop: false,
    buffer: undefined as unknown,
    gain: param(),
    frequency: param(),
    Q: param(),
    pan: param(),
    playbackRate: param(),
    setPeriodicWave: vi.fn(),
    ...{ detune: param(), threshold: param(), knee: param(), ratio: param() },
    ...{ attack: param(), release: param() },
    onended: undefined as (() => void) | undefined,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  });
  const created: ReturnType<typeof node>[] = [];
  const make = () => {
    const made = node();
    created.push(made);
    return made;
  };
  const waves: { real: Float32Array; imag: Float32Array }[] = [];
  const ctx = {
    currentTime: 1,
    sampleRate: 1000,
    destination: node(),
    createGain: make,
    createOscillator: make,
    createBufferSource: make,
    createBiquadFilter: make,
    createStereoPanner: make,
    createPeriodicWave(real: Float32Array, imag: Float32Array) {
      waves.push({ real, imag });
      return waves.at(-1);
    },
    createWaveShaper: make,
    createDynamicsCompressor: make,
    createBuffer: (_: number, length: number, rate: number) => ({
      ...{ length, duration: length / rate },
      copyToChannel: vi.fn(),
    }),
  };
  return { ctx: ctx as unknown as BaseAudioContext, created, waves };
}
