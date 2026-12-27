// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: the crowd that cheers a jump: its claps, its length, one crowd at a time, and the engine
// that goes back meanwhile.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as applauseCode from "../../../src/audio/applause";
import { whiteNoise } from "../../../src/audio/buffers";
import { createRandom } from "../../../src/audio/random";
import { fakeContext } from "./fakeContext";
import { levelOf, peakOf, renderContext } from "./renderContext";

const { CROWD_SECONDS, clapsOf, createApplause } = applauseCode;

/** All samples of the claps, without a pause. */
function clapSamples(rate: number, random: () => number) {
  const work = applauseCode.clapSamples(rate, random);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** A crowd on a context, with the level of the engine that goes back for it. */
function crowd(ctx: BaseAudioContext, ready = true) {
  const noise = ctx.createBuffer(1, 2 * ctx.sampleRate, ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, createRandom(5)), 0);
  const ducked = ctx.createGain().gain;
  const applause = createApplause(ctx, ctx.destination, noise, createRandom(7), ducked);
  if (ready) vi.runAllTimers();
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

describe("REQ-067, REQ-073 the claps are made while the game runs", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout"] }));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("in slices of 2 ms and one clap more at the most, one slice in a picture", () => {
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 0.3));
    const { ctx } = renderContext();
    const buffers = vi.spyOn(ctx, "createBuffer");
    crowd(ctx, false);
    expect(clock).toBe(0);
    const tape = buffers.mock.results[1]?.value as AudioBuffer;
    const slices: number[] = [];
    while (vi.getTimerCount() > 0) {
      const before = clock;
      // A picture takes 16.7 ms.
      vi.advanceTimersByTime(17);
      if (clock > before) slices.push(clock - before);
      if (vi.getTimerCount() > 0) expect(peakOf(tape.getChannelData(0))).toBe(0);
    }
    expect(Math.max(...slices)).toBeLessThan(2 + 2 * 0.3 + 1e-9);
    // About 290 claps, and seven of them in a slice.
    expect(slices.length).toBeGreaterThan(30);
    const seed = 2 ** 32 * createRandom(7)();
    expect(tape.getChannelData(0)).toEqual(clapSamples(16_000, createRandom(seed)));
  });

  it("in slices of at most 20 steps where the browser shows only a coarse clock", () => {
    vi.spyOn(performance, "now").mockReturnValue(100);
    crowd(renderContext().ctx, false);
    let slices = 0;
    for (; vi.getTimerCount() > 0; slices++) vi.advanceTimersByTime(17);
    // About 290 claps and 46 blocks.
    expect(slices).toBeGreaterThanOrEqual(15);
  });

  it("also the last work, after all claps, is cut into steps of at most 2,000 samples", () => {
    const random = createRandom(3);
    let drawn = 0;
    const work = applauseCode.clapSamples(16_000, () => (drawn++, random()));
    let [before, last] = [-1, 0];
    // The steps in which no clap is made: they look for the loudest sample and divide by it.
    while (!work.next().done) {
      last = drawn === before ? last + 1 : 0;
      before = drawn;
    }
    expect(last).toBeGreaterThanOrEqual((2 * 2.8 * 16_000) / 2000);
  });

  it("a crowd that comes earlier cheers without them", () => {
    const cheer = (ready: boolean) => {
      const { ctx, run, playing } = renderContext();
      const { applause } = crowd(ctx, ready);
      applause.play();
      expect(playing()).toBe(8);
      return levelOf(run(0.5));
    };
    const early = cheer(false);
    expect(early).toBeGreaterThan(0.005);
    expect(cheer(true)).toBeGreaterThan(1.1 * early);
  });
});

describe("REQ-067 the crowd in the audio graph", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout"] }));
  afterEach(() => void vi.useRealTimers());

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

  it("is quieter at a lower level, and the engine goes back less", () => {
    const at = (level: number) => {
      const { ctx, run, wait } = renderContext();
      const { applause, ducked } = crowd(ctx);
      applause.play(level);
      wait(0.5);
      return { loud: levelOf(run(0.4)), engine: ducked.value };
    };
    const [full, half] = [at(1), at(0.5)];
    expect(half.loud / full.loud).toBeCloseTo(0.5, 2);
    expect([full.engine, half.engine]).toEqual([expect.closeTo(0.6, 2), expect.closeTo(0.8, 2)]);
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
