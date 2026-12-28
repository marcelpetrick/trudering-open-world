// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088, CR-08: the driver says "erstmal eene rochn" in a recording. Without it they talk without
// words. The line that is cut off, or that nobody may hear, ends at once.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { whiteNoise } from "../../../src/audio/buffers";
import { smokeCredit } from "../../../src/audio/credits";
import { createOneShots } from "../../../src/audio/oneShots";
import { createRandom } from "../../../src/audio/random";
import { createSmokeLine } from "../../../src/audio/smokeLine";
import { createTalk } from "../../../src/audio/talkSound";
import { SMOKE_LINE } from "../../../src/npc/street/smokeBreak";
import { lineSeconds } from "../../../src/npc/street/voices";
import { levelOf, peakOf, renderContext } from "./renderContext";

/** The shipped file: its samples from -1 to 1, and how many are in a second. */
function shipped() {
  const url = new URL(`../../../web/public/${smokeCredit.file}`, import.meta.url);
  const file = readFileSync(url);
  const at = file.indexOf("data") + 8;
  const count = file.readUInt32LE(at - 4) / 2;
  const samples = Float32Array.from(
    { length: count },
    (_, i) => file.readInt16LE(at + 2 * i) / 32768,
  );
  return { samples, rate: file.readUInt32LE(24) };
}

/** A made-up recording as loud as the shipped one: the graph is tested with it, not with the file. */
const RATE = 16_000;
const WORDS = Float32Array.from(
  { length: 2 * RATE },
  (_, i) => 0.17 * Math.sin((2 * Math.PI * 150 * i) / RATE),
);

function driver({ loaded = true } = {}) {
  const made = renderContext();
  const { ctx } = made;
  const buffer = ctx.createBuffer(1, WORDS.length, RATE);
  buffer.copyToChannel(WORDS, 0);
  const recording: { buffer: AudioBuffer | undefined } = { buffer: loaded ? buffer : undefined };
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, createRandom(5)), 0);
  const random = createRandom(7);
  const shots = createOneShots(ctx, ctx.destination, noise, random);
  const line = createSmokeLine(ctx, ctx.destination, recording);
  return {
    ...made,
    recording,
    buffer,
    line,
    talk: createTalk(ctx, ctx.destination, shots, random, line),
  };
}

describe("REQ-088 the line of the driver who smokes", () => {
  it("is the recording, as loud as a person who talks, and frees its nodes", () => {
    const { talk, line, run, joined, playing, buffer } = driver();
    expect(line.voice).toBeUndefined();
    talk.say("smoke", 1);
    expect([joined(), playing(), line.voice]).toEqual([1, 1, "recording"]);
    const heard = run(buffer.duration);
    expect(run(0.1).every((value) => value === 0)).toBe(true);
    expect([joined(), playing()]).toEqual([0, 0]);
    const other = driver();
    other.talk.say("talk", 1);
    const talked = levelOf(other.run(0.62));
    expect(levelOf(heard)).toBeGreaterThan(talked);
    expect(levelOf(heard)).toBeLessThan(3 * talked);
    expect(peakOf(heard)).toBeLessThan(0.5);
  });

  it("gets quieter with the distance, and is silent without a level", () => {
    const loud = (level: number) => {
      const { talk, run } = driver();
      talk.say("smoke", level);
      return levelOf(run(1));
    };
    expect(loud(0.25)).toBeCloseTo(0.25 * loud(1), 5);
    const { talk, line, playing } = driver();
    for (const level of [0, NaN]) talk.say("smoke", level);
    expect([playing(), line.voice]).toEqual([0, undefined]);
  });

  it("is a voice without words while the recording is not there, and the recording the next time", () => {
    const { talk, line, run, recording, buffer } = driver({ loaded: false });
    talk.say("smoke", 1);
    expect(line.voice).toBe("generated");
    const mumbled = run(0.7);
    const other = driver();
    other.talk.say("talk", 1);
    expect(mumbled).toEqual(other.run(0.7));
    recording.buffer = buffer;
    talk.say("smoke", 1);
    expect(line.voice).toBe("recording");
  });

  it("ends within 30 ms without a click when it is cut off, and nothing comes twice", () => {
    const { talk, line, run, playing } = driver();
    line.stop();
    talk.say("smoke", 1);
    run(0.6);
    line.stop();
    line.stop();
    const rest = run(0.1);
    expect(peakOf(rest.subarray(0, 100))).toBeGreaterThan(0.001);
    expect(peakOf(rest.subarray(1000))).toBe(0);
    expect(playing()).toBe(0);
    // A second line ends the first one.
    talk.say("smoke", 1);
    run(0.5);
    talk.say("smoke", 1);
    run(0.05);
    expect(playing()).toBe(1);
  });
});

describe("REQ-088 the shipped recording", () => {
  it("is over before its bubble and its subtitle", () => {
    const { samples, rate } = shipped();
    const seconds = samples.length / rate;
    expect(seconds).toBeGreaterThan(1.6);
    expect(seconds).toBeLessThanOrEqual(lineSeconds(SMOKE_LINE.de));
  });
});
