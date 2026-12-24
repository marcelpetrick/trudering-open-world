// SPDX-License-Identifier: GPL-3.0-or-later
// An audio graph without sound: every node it made, with what was called on it.
import { vi } from "vitest";

export function fakeContext() {
  const param = () => ({
    value: 0,
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });
  const node = () => ({
    type: "",
    loop: false,
    buffer: undefined as unknown,
    gain: param(),
    frequency: param(),
    Q: param(),
    pan: param(),
    playbackRate: param(),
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
  const ctx = {
    currentTime: 1,
    destination: node(),
    createGain: make,
    createOscillator: make,
    createBufferSource: make,
    createBiquadFilter: make,
    createStereoPanner: make,
  };
  return { ctx: ctx as unknown as BaseAudioContext, created };
}
