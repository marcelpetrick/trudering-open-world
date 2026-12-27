// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-019: the context that the tests of the generated sounds measure with. Each value here follows
// from the specification of Web Audio and not from the game.
import { describe, expect, it } from "vitest";
import { RATE, levelOf, peakOf, renderContext, toneOf } from "./renderContext";

/** One second of a sine through a filter. */
function filtered(type: BiquadFilterType, at: number, hz: number, q: number, db = 0) {
  const { ctx, run } = renderContext();
  const filter = ctx.createBiquadFilter();
  Object.assign(filter, { type });
  filter.frequency.value = at;
  filter.Q.value = q;
  filter.gain.value = db;
  filter.connect(ctx.destination);
  const tone = ctx.createOscillator();
  tone.frequency.value = hz;
  tone.connect(filter);
  tone.start();
  run(0.5);
  return toneOf(run(0.5), hz);
}

describe("the measuring context", () => {
  it("plays each wave at its pitch", () => {
    for (const [type, share] of [
      ["sine", 1],
      ["sawtooth", 2 / Math.PI],
      ["triangle", 8 / Math.PI ** 2],
    ] as const) {
      const { ctx, run } = renderContext();
      const tone = ctx.createOscillator();
      tone.type = type;
      tone.frequency.value = 1000;
      tone.connect(ctx.destination);
      tone.start();
      const sound = run(0.5);
      expect(toneOf(sound, 1000)).toBeCloseTo(share, 2);
      expect(toneOf(sound, 1500)).toBeCloseTo(0, 2);
    }
  });

  it("makes a wave of partials as loud as 1", () => {
    const { ctx, run } = renderContext();
    const tone = ctx.createOscillator();
    tone.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(3), new Float32Array([0, 1, 1])));
    tone.frequency.value = 100;
    tone.connect(ctx.destination);
    tone.start();
    const sound = run(0.5);
    expect(peakOf(sound)).toBeCloseTo(1, 2);
    expect(toneOf(sound, 100)).toBeCloseTo(toneOf(sound, 200), 3);
  });

  it("filters: full in the band, -3 dB at the corner, little outside", () => {
    // Q of a low-pass and a high-pass is in dB: -3.01 dB there is the flat filter.
    for (const type of ["lowpass", "highpass"] as const) {
      expect(filtered(type, 1000, 1000, -3.01)).toBeCloseTo(Math.SQRT1_2, 2);
    }
    expect(filtered("lowpass", 1000, 100, -3.01)).toBeCloseTo(1, 2);
    expect(filtered("lowpass", 1000, 10_000, -3.01)).toBeLessThan(0.02);
    expect(filtered("highpass", 1000, 10_000, -3.01)).toBeCloseTo(1, 2);
    expect(filtered("highpass", 1000, 100, -3.01)).toBeLessThan(0.02);
    expect(filtered("bandpass", 1000, 1000, 4)).toBeCloseTo(1, 2);
    expect(filtered("bandpass", 1000, 4000, 4)).toBeLessThan(0.1);
    expect(filtered("peaking", 1000, 1000, 1, 6)).toBeCloseTo(10 ** (6 / 20), 2);
  });

  it("follows the timeline of a parameter", () => {
    const { ctx, wait } = renderContext();
    const { gain } = ctx.createGain();
    expect(gain.value).toBe(1);
    gain.value = 0.5;
    gain.setValueAtTime(1, 1);
    gain.linearRampToValueAtTime(3, 2);
    gain.exponentialRampToValueAtTime(0.03, 4);
    gain.setTargetAtTime(1, 5, 0.1);
    const after = (seconds: number) => {
      wait(seconds);
      return gain.value;
    };
    expect([after(0.5), after(1), after(1.5), after(1)].map((v) => Number(v.toFixed(3)))).toEqual([
      ...[0.5, 2],
      ...[0.3, 0.03],
    ]);
    expect(after(1.1)).toBeCloseTo(1 - 0.97 / Math.E, 3);
    gain.setValueAtTime(9, 6);
    gain.cancelScheduledValues(6);
    expect(after(2)).toBeCloseTo(1, 6);
  });

  it("refuses what a browser refuses", () => {
    const { gain } = renderContext().ctx.createGain();
    expect(() => gain.setValueAtTime(NaN, 0)).toThrow(TypeError);
    expect(() => gain.linearRampToValueAtTime(1, Infinity)).toThrow(TypeError);
    expect(() => gain.exponentialRampToValueAtTime(0, 1)).toThrow(RangeError);
  });

  it("plays a buffer from its offset, once or in a loop, and tells the end", () => {
    const play = (loop: boolean) => {
      const { ctx, run, joined, playing } = renderContext();
      const buffer = ctx.createBuffer(1, RATE, RATE);
      buffer.copyToChannel(
        new Float32Array(RATE).map((_, i) => i / RATE),
        0,
      );
      const source = ctx.createBufferSource();
      Object.assign(source, { buffer, loop });
      source.connect(ctx.destination);
      source.onended = () => {
        source.disconnect();
      };
      source.start(0, 0.75);
      const heard = run(0.5);
      return [heard[0], heard[(RATE * 26) / 100], joined(), playing()];
    };
    expect(play(true)).toEqual([0.75, expect.closeTo(0.01, 6), 1, 1]);
    expect(play(false)).toEqual([0.75, 0, 0, 0]);
  });

  it("measures a level", () => {
    expect(levelOf(new Float32Array([3, -3, 3]))).toBe(3);
  });
});
