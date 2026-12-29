// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092, REQ-096, REQ-097: what is heard of a balloon, from the drop to the splash, and an animal
// that runs off through the leaves.
import { describe, expect, it } from "vitest";
import { whiteNoise } from "../../../src/audio/buffers";
import { createOneShots } from "../../../src/audio/oneShots";
import { createRandom } from "../../../src/audio/random";
import {
  createThrowSounds,
  rustleLevel,
  throwLevel,
  type ThrowSound,
} from "../../../src/audio/throwSound";
import { between, levelOf, peakOf, renderContext, toneOf } from "./renderContext";

function thrown() {
  const made = renderContext();
  const { ctx } = made;
  const noise = ctx.createBuffer(1, 2 * ctx.sampleRate, ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, createRandom(5)), 0);
  const random = createRandom(7);
  const shots = createOneShots(ctx, ctx.destination, noise, random);
  return { ...made, sounds: createThrowSounds(ctx, shots, random) };
}
const heard = (kind: ThrowSound, level: number, seconds: number) => {
  const { sounds, run } = thrown();
  sounds.burst(kind, level);
  return run(seconds);
};

describe("the level at a distance", () => {
  it("REQ-096 is full up to 12 m, a quarter from 48 m, and nothing beyond 200 m", () => {
    expect([0, 12, 24, 48, 200, 200.1, Infinity, NaN].map(throwLevel)).toEqual([
      ...[1, 1, 0.5, 0.25],
      ...[0.25, 0, 0, 0],
    ]);
  });

  it("REQ-092 of the leaves falls to a half at 8 m, and nothing is heard beyond 40 m", () => {
    expect([0, 8, 40, 40.1, NaN].map(rustleLevel)).toEqual([1, 0.5, 1 / 6, 0, 0]);
  });
});

describe("REQ-096, REQ-097 the sounds of a balloon", () => {
  /** Each kind with how long it sounds at most (s) and its loudest peak. */
  const KINDS: readonly (readonly [ThrowSound, number, number])[] = [
    ["splash", 0.8, 0.6],
    ["splat", 0.2, 1],
    ["shot", 0.2, 1],
    ["drop", 0.16, 0.15],
    ["loaded", 0.12, 0.15],
    ["canopy", 0.7, 0.12],
    ["bang", 1.3, 1.6],
    ["shutter", 3.3, 0.8],
  ];
  it.each(KINDS)("%s is heard, ends after %d s, and frees its nodes", (kind, seconds, most) => {
    const { sounds, run, wait, joined, playing } = thrown();
    sounds.burst(kind, 1);
    expect(playing()).toBeGreaterThan(0);
    const peak = peakOf(run(0.1));
    expect(peak).toBeGreaterThan(0.01);
    expect(peak).toBeLessThan(most);
    wait(seconds - 0.1);
    expect([joined(), playing()]).toEqual([0, 0]);
  });

  it("splashes bright at first, and then drops patter, each rising in pitch", () => {
    const sound = heard("splash", 1, 0.45);
    /** How often it changes its sign: more in a brighter sound. */
    const bright = (part: Float32Array) =>
      part.filter((value, i) => value * (part[i - 1] ?? value) < 0).length / part.length;
    expect(bright(between(sound, 0, 0.03))).toBeGreaterThan(
      1.5 * bright(between(sound, 0.372, 0.45)),
    );
    const { ctx, sounds } = thrown();
    const drops: { from: number; to: number; at: number }[] = [];
    const make = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      const tone = make();
      const pitch = tone.frequency;
      const begin = pitch.setValueAtTime.bind(pitch);
      const glide = pitch.exponentialRampToValueAtTime.bind(pitch);
      const drop = { from: 0, to: 0, at: 0 };
      drops.push(drop);
      pitch.setValueAtTime = (hz, at) => {
        Object.assign(drop, { from: hz, at });
        return begin(hz, at);
      };
      pitch.exponentialRampToValueAtTime = (hz, at) => {
        expect(at - drop.at).toBeCloseTo(0.04, 9);
        drop.to = hz;
        return glide(hz, at);
      };
      return tone;
    };
    sounds.burst("splash", 1);
    expect(drops).toHaveLength(5);
    for (const { from, to, at } of drops) {
      expect(from).toBeGreaterThanOrEqual(700);
      expect(from).toBeLessThan(1400);
      expect(to).toBeCloseTo(1.5 * from, 6);
      expect(at).toBeGreaterThanOrEqual(0.05);
      expect(at + 0.04).toBeLessThanOrEqual(0.35);
    }
    expect(drops.map(({ at }) => at)).toEqual(drops.map(({ at }) => at).sort((a, b) => a - b));
  });

  it("splats low, then wet", () => {
    const sound = heard("splat", 1, 0.2);
    const [low, wet] = [between(sound, 0, 0.03), between(sound, 0.045, 0.075)];
    const share = (part: Float32Array) => toneOf(part, 1200) / toneOf(part, 130);
    expect(share(wet)).toBeGreaterThan(2 * share(low));
  });

  it("shoots deep, and clicks twice when it is loaded", () => {
    const shot = heard("shot", 1, 0.1);
    expect(toneOf(shot, 85)).toBeGreaterThan(5 * toneOf(shot, 1000));
    const clicks = heard("loaded", 1, 0.1);
    const [first, gap, second] = [
      between(clicks, 0, 0.01),
      between(clicks, 0.04, 0.059),
      between(clicks, 0.06, 0.07),
    ];
    expect(levelOf(first)).toBeGreaterThan(20 * levelOf(gap));
    expect(levelOf(second)).toBeGreaterThan(20 * levelOf(gap));
  });

  it("REQ-102 bangs deep and loud, and rumbles on for a second", () => {
    const sound = heard("bang", 1, 1);
    expect(peakOf(sound)).toBeGreaterThan(0.6);
    const blow = between(sound, 0.02, 0.12);
    expect(toneOf(blow, 60)).toBeGreaterThan(3 * toneOf(blow, 1500));
    const [rumble, end] = [between(sound, 0.5, 0.6), between(sound, 0.9, 1)];
    expect(levelOf(rumble)).toBeGreaterThan(0.001);
    expect(levelOf(rumble)).toBeGreaterThan(levelOf(end));
  });

  it("REQ-105 rattles as long as the door of the garage rolls, and ends with a blow", () => {
    const sound = heard("shutter", 1, 3.2);
    for (let from = 0; from < 2.8; from += 0.2)
      expect(peakOf(between(sound, from, from + 0.2)), `${from} s`).toBeGreaterThan(0.02);
    const blow = between(sound, 2.95, 3.05);
    expect(toneOf(blow, 90)).toBeGreaterThan(toneOf(blow, 3000));
  });

  it("is quieter farther away, never louder than beside it, and silent without a level", () => {
    const full = peakOf(heard("drop", 1, 0.1));
    expect(peakOf(heard("drop", 0.5, 0.1))).toBeCloseTo(0.5 * full, 3);
    expect(peakOf(heard("drop", 7, 0.1))).toBeCloseTo(full, 6);
    for (const level of [0, -1, NaN]) {
      const { sounds, playing } = thrown();
      sounds.burst("splash", level);
      sounds.rustle(level);
      expect(playing()).toBe(0);
    }
  });
});

describe("REQ-092 leaves", () => {
  it("rustle softly, and at most two animals at once", () => {
    const { sounds, run, wait, playing, joined } = thrown();
    sounds.rustle(1);
    const sound = run(0.1);
    expect(peakOf(sound)).toBeGreaterThan(0.005);
    expect(peakOf(sound)).toBeLessThan(0.05);
    sounds.rustle(0.5);
    sounds.rustle(1);
    expect(playing()).toBe(2);
    wait(0.28);
    expect(playing()).toBe(1);
    // The first one is over, so there is room again.
    sounds.rustle(1);
    expect(playing()).toBe(2);
    wait(0.4);
    expect([joined(), playing()]).toEqual([0, 0]);
  });
});
