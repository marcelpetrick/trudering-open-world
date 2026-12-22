// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: the soft hum of the toy airplane.
import { describe, expect, it } from "vitest";
import { createPropeller, propellerLevel, propellerVoice } from "../../../src/audio/propeller";

describe("REQ-057 propeller voice", () => {
  it("is silent without a plane and grows with the power", () => {
    expect(propellerLevel(undefined)).toBe(0);
    expect(propellerLevel(NaN)).toBe(0);
    expect(propellerLevel(0.3)).toBeGreaterThan(0);
    expect(propellerLevel(1)).toBe(1);
    expect(propellerLevel(5)).toBe(1);
    expect(propellerLevel(0.3)).toBeLessThan(propellerLevel(0.8));
  });
  it("hums higher and brighter with more power, and stays soft", () => {
    const slow = propellerVoice(0.3);
    const fast = propellerVoice(1);
    expect(fast.hz).toBeGreaterThan(slow.hz);
    expect(fast.cutoff).toBeGreaterThan(slow.cutoff);
    // Softer than the siren (0.2) and a traffic horn (0.25).
    expect(fast.gain).toBeLessThan(0.1);
  });
});

function fakeContext() {
  const param = () => {
    const calls: number[] = [];
    return { value: 0, calls, setTargetAtTime: (value: number) => calls.push(value) };
  };
  const oscillators: ReturnType<typeof oscillator>[] = [];
  const gains: ReturnType<typeof gain>[] = [];
  const log: string[] = [];
  const oscillator = () => ({
    type: "",
    frequency: param(),
    onended: undefined as (() => void) | undefined,
    connect: () => undefined,
    start: () => log.push("start"),
    stop: () => log.push("stop"),
  });
  const gain = () => ({
    gain: param(),
    connect: () => undefined,
    disconnect: () => log.push("off"),
  });
  const ctx = {
    currentTime: 1,
    createOscillator: () => {
      const node = oscillator();
      oscillators.push(node);
      return node;
    },
    createGain: () => {
      const node = gain();
      gains.push(node);
      return node;
    },
    createBiquadFilter: () => ({ type: "", frequency: param(), connect: () => undefined }),
  };
  return { ctx: ctx as unknown as BaseAudioContext, oscillators, gains, log };
}

describe("REQ-057 propeller in the audio graph", () => {
  it("makes no node before the first flight, and stops and frees them after it", () => {
    const { ctx, oscillators, gains, log } = fakeContext();
    const propeller = createPropeller(ctx, {} as AudioNode);
    propeller.play(undefined);
    expect(oscillators).toEqual([]);
    propeller.play(0.5);
    propeller.play(0.9);
    const made = oscillators.length;
    expect(made).toBeGreaterThan(0);
    const [low = NaN, high = NaN] = oscillators[0]?.frequency.calls ?? [];
    expect(high).toBeGreaterThan(low);
    expect(log).toEqual(Array(made).fill("start"));
    propeller.play(undefined);
    expect(gains[0]?.gain.calls.at(-1)).toBe(0);
    expect(log.filter((entry) => entry === "stop")).toHaveLength(made);
    for (const { onended } of oscillators) onended?.();
    expect(log).toContain("off");
    propeller.play(undefined);
    expect(log.filter((entry) => entry === "stop")).toHaveLength(made);
    propeller.play(0.5);
    expect(oscillators).toHaveLength(2 * made);
  });
});
