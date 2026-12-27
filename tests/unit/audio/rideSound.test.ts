// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090, REQ-093: the doors and the air brake of the bus, and the bell of the bicycle.
import { describe, expect, it } from "vitest";
import { whiteNoise } from "../../../src/audio/buffers";
import { createOneShots } from "../../../src/audio/oneShots";
import { createRandom } from "../../../src/audio/random";
import { BELL, createRideSounds, ringBell } from "../../../src/audio/rideSound";
import { between, levelOf, peakOf, renderContext, toneOf } from "./renderContext";

function ride() {
  const made = renderContext();
  const { ctx } = made;
  const noise = ctx.createBuffer(1, 2 * ctx.sampleRate, ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, createRandom(5)), 0);
  const shots = createOneShots(ctx, ctx.destination, noise, createRandom(7));
  return { ...made, sounds: createRideSounds(ctx, ctx.destination, shots) };
}

describe("REQ-090 the bus", () => {
  it("opens its doors with a hiss that gets lower, and a knock at the end", () => {
    const { sounds, run, wait, joined, playing } = ride();
    sounds.play("doors");
    const sound = run(0.6);
    expect(peakOf(sound)).toBeLessThan(0.3);
    const [early, late] = [between(sound, 0, 0.1), between(sound, 0.2, 0.3)];
    // The share of the low band. Noise is uneven, so it needs many pitches.
    const low = Array.from({ length: 25 }, (_, i) => 500 + 20 * i);
    const dull = (part: Float32Array) =>
      low.reduce((sum, hz) => sum + toneOf(part, hz) ** 2, 0) / levelOf(part) ** 2;
    expect(dull(late)).toBeGreaterThan(4 * dull(early));
    // The knock is a low tone, and nothing of it is there before.
    const [hiss, knock] = [between(sound, 0.38, 0.44), between(sound, 0.45, 0.5)];
    expect(toneOf(knock, 80)).toBeGreaterThan(0.02);
    expect(toneOf(knock, 80)).toBeGreaterThan(10 * toneOf(hiss, 80));
    wait(0.6);
    expect([joined(), playing()]).toEqual([0, 0]);
  });

  it("lets off the air of its brake: a bright hiss of 0.35 s", () => {
    const { sounds, run, wait, joined, playing } = ride();
    sounds.play("airBrake");
    const sound = run(0.4);
    expect(peakOf(sound)).toBeGreaterThan(0.02);
    expect(peakOf(sound)).toBeLessThan(0.12);
    const early = between(sound, 0, 0.1);
    expect(toneOf(early, 300)).toBeLessThan(0.1 * levelOf(early));
    const late = levelOf(between(sound, 0.35, 0.4)) / levelOf(between(sound, 0.01, 0.06));
    expect(late).toBeGreaterThan(0.05);
    expect(late).toBeLessThan(0.15);
    wait(0.6);
    expect([joined(), playing()]).toEqual([0, 0]);
  });
});

describe("REQ-093 the bell of the bicycle", () => {
  it("rings twice, with seven quick strokes each", () => {
    expect(BELL.strokes).toHaveLength(14);
    expect(BELL.strokes[0]).toBe(0);
    expect(BELL.strokes[6]).toBeCloseTo(0.204, 9);
    expect(BELL.strokes[7]).toBeCloseTo(0.42, 9);
    expect(BELL.strokes[13]).toBeCloseTo(0.624, 9);
  });

  it("sounds like a small bar of metal, and each stroke is heard anew", () => {
    const { ctx, run, joined, playing } = renderContext();
    ringBell(ctx, ctx.destination, BELL.strokes, 1);
    // Three tones, however many strokes.
    expect([joined(), playing()]).toEqual([1, 3]);
    const sound = run(1.3);
    const first = between(sound, 0, 0.2);
    const tones = BELL.tones.map(({ hz }) => toneOf(first, hz));
    expect(tones[0]).toBeGreaterThan(tones[1] ?? NaN);
    expect(tones[1]).toBeGreaterThan(tones[2] ?? NaN);
    expect(tones[2]).toBeGreaterThan(0.005);
    expect(toneOf(first, 3000)).toBeLessThan(0.005);
    // The high tones die between the strokes, so the level jumps with a stroke.
    const [before, after] = [between(sound, 0.4, 0.42), between(sound, 0.421, 0.441)];
    expect(levelOf(after)).toBeGreaterThan(1.8 * levelOf(before));
    expect(peakOf(sound)).toBeGreaterThan(0.3);
    expect(0.7 * peakOf(sound)).toBeLessThan(0.55);
    expect([joined(), playing()]).toEqual([0, 0]);
  });

  it("clinks once and quieter over a bump", () => {
    const { sounds, run, wait, joined, playing } = ride();
    sounds.play("bump");
    const sound = run(0.3);
    expect(peakOf(sound)).toBeGreaterThan(0.08);
    expect(peakOf(sound)).toBeLessThan(0.4 * BELL.level * 1.63);
    expect(levelOf(between(sound, 0.2, 0.3))).toBeLessThan(0.3 * levelOf(between(sound, 0, 0.1)));
    wait(0.3);
    expect([joined(), playing()]).toEqual([0, 0]);
  });
});
