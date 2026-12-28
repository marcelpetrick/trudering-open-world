// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: how people talk and mutter after the first shout, and the lighter of the driver.
import { describe, expect, it } from "vitest";
import { whiteNoise } from "../../../src/audio/buffers";
import { createOneShots } from "../../../src/audio/oneShots";
import { createRandom } from "../../../src/audio/random";
import { createTalk } from "../../../src/audio/talkSound";
import { fakeContext } from "./fakeContext";
import { between, levelOf, peakOf, renderContext, toneOf } from "./renderContext";

/** The recorded line of smokeLine.test.ts is not there. */
const silent = { play: () => false };

function person() {
  const made = renderContext();
  const { ctx } = made;
  const noise = ctx.createBuffer(1, 2 * ctx.sampleRate, ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, createRandom(5)), 0);
  const shots = createOneShots(ctx, ctx.destination, noise, createRandom(7));
  return { ...made, talk: createTalk(ctx, ctx.destination, shots, createRandom(7), silent) };
}
const said = (manner: "talk" | "mutter", level = 1) => {
  const { talk, run } = person();
  talk.say(manner, level);
  return run(0.7);
};

describe("REQ-088 talk", () => {
  it.each(["talk", "mutter"] as const)("%s has three syllables with pauses", (manner) => {
    const sound = said(manner);
    for (const from of [0, 0.23, 0.46]) {
      const spoken = levelOf(between(sound, from + 0.04, from + 0.1));
      expect(spoken).toBeGreaterThan(0.005);
      expect(levelOf(between(sound, from + 0.18, from + 0.22))).toBeLessThan(0.1 * spoken);
    }
  });

  it("is louder than an afterthought, and both are far below the limiter", () => {
    const [talk, mutter] = [levelOf(said("talk")), levelOf(said("mutter"))];
    expect(mutter).toBeLessThan(0.6 * talk);
    expect(mutter).toBeGreaterThan(0.2 * talk);
    expect(peakOf(said("talk"))).toBeLessThan(0.3);
    expect(levelOf(said("talk", 0.5))).toBeCloseTo(0.5 * talk, 4);
  });

  it("an afterthought is lower and duller, and its voice does not rise", () => {
    const pitches = (manner: "talk" | "mutter") => {
      const { ctx, created } = fakeContext();
      const shots = createOneShots(ctx, ctx.destination, {} as AudioBuffer, () => 0.5);
      createTalk(ctx, ctx.destination, shots, () => 0.5, silent).say(manner, 1);
      const voice = created.find(({ type }) => type === "sawtooth")?.frequency;
      const { setValueAtTime, linearRampToValueAtTime } = voice ?? {};
      const [[from = NaN] = []] = (setValueAtTime?.mock.calls ?? []) as number[][];
      const [[top = NaN] = []] = (linearRampToValueAtTime?.mock.calls ?? []) as number[][];
      const dull = created.find(({ type }) => type === "lowpass")?.frequency.value;
      return [from, top / from, dull];
    };
    // 250 Hz is the middle of a shout.
    expect(pitches("talk")).toEqual([0.75 * 250, expect.closeTo(1.1, 9), 4000]);
    expect(pitches("mutter")).toEqual([0.6 * 250, 1, 900]);
  });

  it("frees its nodes, and is silent without a level", () => {
    const { talk, wait, joined, playing } = person();
    for (const level of [0, NaN]) {
      talk.say("talk", level);
      talk.lighter(level, true);
    }
    expect(playing()).toBe(0);
    talk.say("talk", 1);
    expect([joined(), playing()]).toEqual([1, 1]);
    wait(0.7);
    expect([joined(), playing()]).toEqual([0, 0]);
  });
});

describe("REQ-088 the lighter", () => {
  it("is one light click, and with a flame a hiss after it", () => {
    const strike = (flame: boolean) => {
      const { talk, run, playing } = person();
      talk.lighter(1, flame);
      return { nodes: playing(), sound: run(0.3) };
    };
    const [click, flame] = [strike(false), strike(true)];
    expect([click.nodes, flame.nodes]).toEqual([1, 2]);
    const start = peakOf(between(click.sound, 0, 0.012));
    expect(start).toBeGreaterThan(0.01);
    expect(start).toBeLessThan(0.12);
    expect(peakOf(between(click.sound, 0.05, 0.3))).toBe(0);
    const hiss = between(flame.sound, 0.1, 0.2);
    expect(peakOf(hiss)).toBeGreaterThan(0.005);
    expect(peakOf(hiss)).toBeLessThan(start);
    expect(toneOf(hiss, 300)).toBeLessThan(0.1 * levelOf(hiss));
  });
});
