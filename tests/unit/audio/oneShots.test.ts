// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-019: the two short voices that most sounds are made of.
import { describe, expect, it } from "vitest";
import { whiteNoise } from "../../../src/audio/buffers";
import { createOneShots } from "../../../src/audio/oneShots";
import { createRandom } from "../../../src/audio/random";
import { fakeContext } from "./fakeContext";
import { between, levelOf, peakOf, renderContext, toneOf } from "./renderContext";

function shots() {
  const made = renderContext();
  const { ctx } = made;
  const noise = ctx.createBuffer(1, 2 * ctx.sampleRate, ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, createRandom(5)), 0);
  return { ...made, ...createOneShots(ctx, ctx.destination, noise, createRandom(7)) };
}

describe("REQ-019 a burst of noise", () => {
  it("sounds in its band, at its time, and frees its nodes", () => {
    const { burst, run, joined, playing } = shots();
    burst(0.1, "bandpass", 2000, 8, 0.5, 0.01, 0.2);
    const sound = run(0.4);
    expect(peakOf(between(sound, 0, 0.099))).toBe(0);
    const loud = between(sound, 0.1, 0.16);
    expect(levelOf(loud)).toBeGreaterThan(0.01);
    expect(toneOf(loud, 400)).toBeLessThan(0.1 * levelOf(loud));
    expect(peakOf(between(sound, 0.331, 0.4))).toBe(0);
    expect([joined(), playing()]).toEqual([0, 0]);
  });

  it("begins at any place of the noise and does not run out of it", () => {
    const { ctx, created } = fakeContext();
    const noise = ctx.createBuffer(1, 2000, 1000);
    createOneShots(ctx, ctx.destination, noise, () => 0.99).burst(3, "highpass", 900, 1, 1, 0, 1);
    const source = created.find(({ buffer }) => buffer === noise);
    expect(source?.loop).toBe(true);
    expect(source?.start).toHaveBeenCalledExactlyOnceWith(3, 1.98);
    expect(source?.stop).toHaveBeenCalledExactlyOnceWith(4.02);
  });

  it("keeps its band, or moves it within a time", () => {
    const pitch = (sweep?: readonly [number, number]) => {
      const { ctx, created } = fakeContext();
      const noise = ctx.createBuffer(1, 2000, 1000);
      const { burst } = createOneShots(ctx, ctx.destination, noise, () => 0);
      burst(1, "bandpass", 1800, 1, 1, 0, 1, sweep);
      const band = created.find(({ type }) => type === "bandpass")?.frequency;
      return [
        band?.value,
        band?.setValueAtTime.mock.calls,
        band?.exponentialRampToValueAtTime.mock.calls,
      ];
    };
    expect(pitch()).toEqual([1800, [], []]);
    expect(pitch([500, 0.25])).toEqual([1800, [[1800, 1]], [[500, 1.25]]]);
  });
});

describe("REQ-019 a thump", () => {
  it("is a tone whose pitch glides while it fades", () => {
    const { thump, run, joined, playing } = shots();
    thump(0, 400, 800, 0.5, 0.4);
    const sound = run(0.5);
    expect(peakOf(sound)).toBeGreaterThan(0.45);
    expect(peakOf(sound)).toBeLessThanOrEqual(0.5);
    const [early, late] = [between(sound, 0, 0.05), between(sound, 0.2, 0.25)];
    expect(toneOf(early, 420)).toBeGreaterThan(3 * toneOf(early, 600));
    expect(toneOf(late, 600)).toBeGreaterThan(3 * toneOf(late, 420));
    expect([joined(), playing()]).toEqual([0, 0]);
  });
});
