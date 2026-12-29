// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-099: what is heard of a race: the countdown, the gates and the end.
import { describe, expect, it } from "vitest";
import { whiteNoise } from "../../../src/audio/buffers";
import { createOneShots } from "../../../src/audio/oneShots";
import { createRaceSounds, type RaceSound } from "../../../src/audio/raceSound";
import { createRandom } from "../../../src/audio/random";
import { between, peakOf, renderContext, toneOf } from "./renderContext";

function sounds() {
  const made = renderContext();
  const { ctx } = made;
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  noise.copyToChannel(whiteNoise(noise.length, createRandom(5)), 0);
  const shots = createOneShots(ctx, ctx.destination, noise, createRandom(7));
  return { ...made, race: createRaceSounds(ctx, shots) };
}

describe("REQ-099 the sounds of a race", () => {
  it.each<[RaceSound, seconds: number]>([
    ["count", 0.3],
    ["go", 0.6],
    ["gate", 0.4],
    ["missed", 0.4],
    ["finish", 1],
  ])("%s is heard, not too loud, and frees its nodes", (kind, seconds) => {
    const { race, run, joined, playing } = sounds();
    race(kind);
    const peak = peakOf(run(seconds));
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThan(0.7);
    expect([joined(), playing()]).toEqual([0, 0]);
  });

  it("goes up for a gate and down for a missed one", () => {
    const tones = (kind: RaceSound) => {
      const { race, run } = sounds();
      race(kind);
      return run(0.4);
    };
    const gate = tones("gate");
    expect(toneOf(between(gate, 0, 0.08), 659)).toBeGreaterThan(
      3 * toneOf(between(gate, 0, 0.08), 988),
    );
    expect(toneOf(between(gate, 0.2, 0.3), 988)).toBeGreaterThan(
      3 * toneOf(between(gate, 0.2, 0.3), 659),
    );
    const missed = tones("missed");
    expect(toneOf(between(missed, 0.2, 0.3), 160)).toBeGreaterThan(
      toneOf(between(missed, 0.2, 0.3), 240),
    );
  });
});
