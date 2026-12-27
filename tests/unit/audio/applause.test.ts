// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: the crowd that cheers a jump: its claps, its length, one crowd at a time, and the engine
// that goes back meanwhile.
import { describe, expect, it } from "vitest";
import { CROWD_SECONDS, clapSamples, clapsOf, createApplause } from "../../../src/audio/applause";
import { whiteNoise } from "../../../src/audio/buffers";
import { createRandom } from "../../../src/audio/random";
import { fakeContext } from "./fakeContext";
import { levelOf, peakOf, renderContext } from "./renderContext";

/** A crowd on a context, with the level of the engine that goes back for it. */
function crowd(ctx: BaseAudioContext) {
  const noise = ctx.createBuffer(1, 2 * ctx.sampleRate, ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, createRandom(5)), 0);
  const ducked = ctx.createGain().gain;
  const applause = createApplause(ctx, ctx.destination, noise, createRandom(7), ducked);
  return { applause, ducked };
}

describe("REQ-067 the claps of the crowd", () => {
  const claps = clapsOf(createRandom(1));

  it("come from 24 people, each with 3.5 to 5 claps a second", () => {
    // Each person begins anew at the front, within 0.35 s.
    const starts = claps.flatMap(({ at }, i) =>
      i === 0 || at < (claps[i - 1]?.at ?? 0) ? [i] : [],
    );
    expect(starts).toHaveLength(24);
    expect(Math.max(...starts.map((i) => claps[i]?.at ?? NaN))).toBeLessThan(0.35);
    for (const [n, start] of starts.entries()) {
      const own = claps.slice(start, starts[n + 1]);
      const gaps = own.slice(1).map(({ at }, i) => at - (own[i]?.at ?? NaN));
      const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
      expect(1 / mean).toBeGreaterThan(3.5 / 1.12);
      expect(1 / mean).toBeLessThan(5 / 0.88);
      // 12 % early or late at the most, so the longest gap is not twice the shortest.
      expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.12 / 0.88);
    }
    expect(Math.max(...claps.map(({ at }) => at))).toBeLessThan(CROWD_SECONDS);
  });

  it("differ from hand to hand", () => {
    const span = (values: number[]) => [Math.min(...values), Math.max(...values)];
    const [low = 0, high = 0] = span(claps.map(({ hz }) => hz));
    expect([low >= 1000, low < 1100, high > 2300, high <= 2400]).toEqual(Array(4).fill(true));
    const [short = 0, long = 0] = span(claps.map(({ decay }) => decay));
    expect([short >= 0.012, short < 0.013, long > 0.024, long <= 0.025]).toEqual(
      Array(4).fill(true),
    );
  });

  it("fill 2.8 s, the loudest at 1, the same for the same seed", () => {
    const samples = clapSamples(16_000, createRandom(3));
    expect(samples).toHaveLength(2.8 * 16_000);
    expect(peakOf(samples)).toBeCloseTo(1, 6);
    expect(clapSamples(16_000, createRandom(3))).toEqual(samples);
    // Nobody claps in the first moment, and somebody does at any later time.
    for (let t = 0.4; t < 2.7; t += 0.1) {
      expect(levelOf(samples.subarray(t * 16_000, (t + 0.1) * 16_000))).toBeGreaterThan(0.02);
    }
  });

  it("stay numbers when chance gives no noise at all", () => {
    expect(peakOf(clapSamples(8000, () => 0.5))).toBe(0);
  });
});

describe("REQ-067 the crowd in the audio graph", () => {
  it("swells, stays below the master level, and is over after 2.8 s", () => {
    const { ctx, run, wait, joined, playing } = renderContext();
    const { applause } = crowd(ctx);
    expect([joined(), playing()]).toEqual([0, 0]);
    applause.play();
    expect(peakOf(run(0.002))).toBeLessThan(0.02);
    wait(0.5);
    const loud = run(0.4);
    // The claps alone reach 0.28; the voices and the murmur come on top.
    expect(peakOf(loud)).toBeGreaterThan(0.15);
    expect(peakOf(loud)).toBeLessThan(0.45);
    wait(1.4);
    expect(levelOf(run(0.3))).toBeLessThan(0.6 * levelOf(loud));
    wait(0.21);
    expect(peakOf(run(0.05))).toBe(0);
    expect([joined(), playing()]).toEqual([0, 0]);
  });

  it("cheers with voices between the claps", () => {
    const { ctx, created } = fakeContext();
    crowd(ctx).applause.play();
    const voices = created.filter(({ type }) => type === "sawtooth");
    expect(voices).toHaveLength(6);
    const pitches = voices.map(({ frequency }) => {
      const [[hz = NaN, at = NaN] = []] = frequency.setValueAtTime.mock.calls as number[][];
      expect(at).toBe(1);
      expect(frequency.linearRampToValueAtTime.mock.calls).toEqual([
        [1.25 * hz, 1.35],
        [1.25 * 0.85 * hz, 2.6],
      ]);
      return hz;
    });
    expect(pitches).toEqual([...pitches].sort((a, b) => a - b));
    expect(pitches[0]).toBeGreaterThanOrEqual(190);
    expect(pitches[0]).toBeLessThan(190 + 230 / 6);
    expect(pitches[5]).toBeGreaterThanOrEqual(420 - 230 / 6);
    expect(pitches[5]).toBeLessThan(420);
    const bands = created.filter(({ type }) => type === "bandpass");
    expect(bands.map(({ frequency, Q }) => [frequency.value, Q.value])).toEqual([
      [900, 0.5],
      [800, 5],
      [1200, 7],
    ]);
  });

  it("is one crowd: a new jump fades the old one within 60 ms", () => {
    const { ctx, run, wait, joined, playing } = renderContext();
    const { applause } = crowd(ctx);
    applause.play();
    wait(1);
    const one = playing();
    applause.play();
    expect(playing()).toBe(2 * one);
    wait(0.07);
    expect([joined(), playing()]).toEqual([1, one]);
    // The end of the old one does not end the new one.
    expect(levelOf(run(0.2))).toBeGreaterThan(0.02);
    wait(2.6);
    expect([joined(), playing()]).toEqual([0, 0]);
  });

  it("puts the engine back to 0.6, and lets it return", () => {
    const { ctx, wait } = renderContext();
    const { applause, ducked } = crowd(ctx);
    expect(ducked.value).toBe(1);
    applause.play();
    wait(0.2);
    expect(ducked.value).toBeCloseTo(0.6, 2);
    wait(1.95);
    expect(ducked.value).toBeCloseTo(0.6, 2);
    wait(0.6);
    expect(ducked.value).toBeCloseTo(1, 1);
    // A second jump during the return: the old return does not lift the engine too early.
    applause.play();
    wait(1);
    applause.play();
    wait(1.5);
    expect(ducked.value).toBeCloseTo(0.6, 2);
  });

  it("ends at once with stop(), and the engine is back; without a crowd nothing happens", () => {
    const { ctx, run, wait, joined, playing } = renderContext();
    const { applause, ducked } = crowd(ctx);
    applause.stop();
    expect(ducked.value).toBe(1);
    applause.play();
    wait(0.5);
    applause.stop();
    applause.stop();
    wait(0.1);
    expect([joined(), playing()]).toEqual([0, 0]);
    expect(ducked.value).toBeCloseTo(1, 2);
    expect(peakOf(run(0.1))).toBe(0);
    wait(2.5);
    expect(ducked.value).toBeCloseTo(1, 6);
  });
});
