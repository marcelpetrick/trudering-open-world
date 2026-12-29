// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-086: the horn of each vehicle of the player: seven sounds that nobody mixes up, none too loud,
// held as long as the key, and one at a time.
import { describe, expect, it } from "vitest";
import { HORNS, PLAIN } from "../../../src/audio/hornTones";
import { OWN_HORNS, ownHornOf, type DiscHorn, type HornId } from "../../../src/audio/ownHorn";
import { createOwnHorn } from "../../../src/audio/ownHornSound";
import { MASTER_VOLUME } from "../../../src/audio/settings";
import { fakeContext } from "./fakeContext";
import { between, levelOf, peakOf, renderContext, toneOf } from "./renderContext";

const IDS = Object.keys(OWN_HORNS) as HornId[];
const discsOf = (id: HornId) => ownHornOf(id) as DiscHorn;
const HELD = IDS.filter((id) => ownHornOf(id).kind === "discs");

function honk(id: HornId, least?: number) {
  const made = renderContext();
  const horn = createOwnHorn(made.ctx, made.ctx.destination);
  horn.play(id, least);
  return { ...made, horn };
}
/** For how long (s) a horn sounds, to 10 ms. */
function lengthOf({ playing, wait }: ReturnType<typeof honk>) {
  let steps = 0;
  for (; playing() > 0 && steps < 1000; steps++) wait(0.01);
  return steps / 100;
}

describe("REQ-086 seven horns", () => {
  it("are one for each vehicle, and no two are alike", () => {
    expect([...IDS].sort()).toEqual([
      "airplane",
      "bicycle",
      "buggy",
      "bus",
      "hatchback",
      "pogo",
      "tank",
    ]);
    expect(new Set(IDS.map((id) => JSON.stringify(ownHornOf(id)))).size).toBe(7);
  });

  it("are far apart in pitch: at least 0.6 octaves between the vehicles with an engine", () => {
    const low = HELD.map((id) => discsOf(id).tones[0]).sort((a, b) => a - b);
    expect(low).toEqual([104, 220, 415, 640]);
    low.slice(1).forEach((hz, i) => {
      expect(Math.log2(hz / (low[i] ?? NaN))).toBeGreaterThan(0.6);
    });
  });

  it.each(IDS)("%s is as loud as the others, and hardly pushes the engine down", (id) => {
    const peak = MASTER_VOLUME * peakOf(honk(id).run(0.5));
    // The limiter begins at 0.5.
    expect(peak).toBeGreaterThan(0.2);
    expect(peak).toBeLessThan(0.55);
  });

  it("have their tones: two discs for the engines", () => {
    for (const id of HELD) {
      const { run } = honk(id);
      const sound = run(0.16);
      const steady = between(sound, 0.08, 0.16);
      const { tones, level } = discsOf(id);
      // 80 ms are too short to part the two tones of the buggy.
      for (const hz of tones) expect(toneOf(steady, hz)).toBeGreaterThan(0.08 * level);
      expect(peakOf(sound.subarray(0, 8))).toBeLessThan(0.02);
    }
  });

  it("sing toot-toot-tweet in the airplane: three notes, each higher", () => {
    const sound = honk("airplane").run(0.6);
    const notes = [
      [784, 0.01, 0.06],
      [988, 0.12, 0.17],
      [1319, 0.24, 0.44],
    ] as const;
    for (const [hz, from, to] of notes) {
      const note = between(sound, from, to);
      for (const [other] of notes) {
        if (other !== hz) expect(toneOf(note, hz)).toBeGreaterThan(3 * toneOf(note, other));
      }
      // A quarter of it one octave higher.
      expect(toneOf(note, 2 * hz) / toneOf(note, hz)).toBeCloseTo(0.25 / (8 / Math.PI ** 2), 1);
    }
    // A short silence parts the notes.
    expect(peakOf(between(sound, 0.092, 0.108))).toBeLessThan(0.001);
    expect(peakOf(between(sound, 0.49, 0.6))).toBeLessThan(0.001);
  });

  it("squeak on the pogo stick: up, down, and quieter the breath in", () => {
    const sound = honk("pogo").run(0.35);
    const [squeak, breath] = [between(sound, 0.01, 0.15), between(sound, 0.21, 0.29)];
    expect(levelOf(breath)).toBeLessThan(0.6 * levelOf(squeak));
    expect(levelOf(breath)).toBeGreaterThan(0.1 * levelOf(squeak));
    expect(peakOf(between(sound, 0.175, 0.198))).toBeLessThan(0.01);
    const { ctx, created } = fakeContext();
    createOwnHorn(ctx, ctx.destination).play("pogo");
    const saw = created.find(({ type }) => type === "sawtooth")?.frequency;
    const round = (calls: unknown) =>
      (calls as number[][]).map((call) => call.map((value) => Number(value.toFixed(6))));
    expect(round(saw?.setValueAtTime.mock.calls)).toEqual([
      [820, 1],
      [760, 1.2],
    ]);
    expect(round(saw?.linearRampToValueAtTime.mock.calls)).toEqual([
      [1480, 1.05],
      [1050, 1.17],
      [610, 1.31],
    ]);
  });
});

describe("REQ-086 how long a horn sounds", () => {
  it.each([
    ["hatchback", 0.18, 4, 0.045],
    ["bus", 0.3, 4, 0.08],
    ["tank", 0.5, 5, 0.15],
  ] as const)(
    "%s: at least %d s, at most %d s, and as long as the key between",
    (id, least, most, release) => {
      const tapped = honk(id);
      tapped.horn.release();
      tapped.horn.release();
      expect(lengthOf(tapped)).toBeCloseTo(least + release, 1);
      const held = honk(id);
      held.wait(1);
      held.horn.release();
      expect(1 + lengthOf(held)).toBeCloseTo(1 + release, 1);
      const stuck = honk(id);
      expect(lengthOf(stuck)).toBeCloseTo(most + release, 1);
      expect(stuck.joined()).toBe(0);
      // Too late, and nothing begins again.
      stuck.horn.release();
      stuck.horn.cut();
      expect(stuck.playing()).toBe(0);
    },
  );

  it("the beep of the buggy is always the same", () => {
    const [tapped, stuck] = [honk("buggy", 0.5), honk("buggy")];
    tapped.horn.release();
    expect(lengthOf(tapped)).toBeCloseTo(0.19, 1);
    expect(lengthOf(stuck)).toBeCloseTo(0.19, 1);
  });

  it("a key that comes up after the longest time, but in the release, changes nothing", () => {
    const now = honk("hatchback");
    now.wait(4.02);
    now.horn.release();
    expect(4.02 + lengthOf(now)).toBeCloseTo(4.045, 1);
  });

  it.each(["hatchback", "bus", "tank"] as const)(
    "%s: only the first release counts, also while it falls silent",
    (id) => {
      /** What sounds after a press of 1 s, with more releases before some of the steps of 10 ms. */
      const fall = (again: (step: number) => boolean) => {
        const { horn, wait, run } = honk(id);
        wait(1);
        horn.release();
        return Array.from({ length: 20 }, (_, step) => {
          if (again(step)) horn.release();
          return peakOf(run(0.01));
        });
      };
      const once = fall(() => false);
      expect(once.at(-1)).toBe(0);
      expect(fall((step) => step === 3)).toEqual(once);
      expect(fall(() => true)).toEqual(once);
    },
  );

  it("each new press has a release of its own", () => {
    const now = honk("hatchback");
    now.wait(1);
    now.horn.release();
    now.horn.play("hatchback");
    now.wait(1);
    now.horn.release();
    expect(lengthOf(now)).toBeCloseTo(0.045, 1);
  });

  it("the called car honks for the time that it is told", () => {
    const called = honk("hatchback", 0.5);
    called.horn.release();
    expect(lengthOf(called)).toBeCloseTo(0.545, 1);
  });

  it("swells, stays, and falls without a click", () => {
    const { run, wait, horn } = honk("hatchback");
    const start = run(0.03);
    expect(peakOf(between(start, 0, 0.003))).toBeLessThan(
      0.4 * peakOf(between(start, 0.015, 0.03)),
    );
    wait(0.5);
    horn.release();
    const end = run(0.05);
    expect(peakOf(between(end, 0.035, 0.044))).toBeLessThan(0.4 * peakOf(between(end, 0, 0.01)));
    expect(peakOf(between(end, 0.0452, 0.05))).toBe(0);
  });

  it.each(["airplane", "pogo", "bicycle"] as const)("%s plays to its end", (id) => {
    const [tapped, whole] = [honk(id), honk(id)];
    tapped.horn.release();
    expect(lengthOf(tapped)).toBe(lengthOf(whole));
    expect(tapped.joined()).toBe(0);
  });
});

describe("REQ-086 one horn at a time", () => {
  it.each(IDS)("%s: a new press fades the old one in 15 ms", (id) => {
    const { horn, wait, playing, joined } = honk(id);
    const voices = playing();
    expect(voices).toBeLessThanOrEqual(3);
    wait(0.1);
    horn.play(id);
    expect([joined(), playing()]).toEqual([2, 2 * voices]);
    wait(0.02);
    expect([joined(), playing()]).toEqual([1, voices]);
    // The end of the old one does not take the new one's release away.
    horn.cut();
    wait(0.02);
    expect([joined(), playing()]).toEqual([0, 0]);
  });

  it("each press is one onset, with the pitch a little flat at first", () => {
    const { ctx, created, waves } = fakeContext();
    const horn = createOwnHorn(ctx, ctx.destination);
    horn.play("bus");
    horn.play("bus");
    const discs = created.filter(({ start }) => start.mock.calls.length > 0);
    expect(discs).toHaveLength(4);
    for (const { start } of discs) expect(start).toHaveBeenCalledTimes(1);
    expect(discs[0]?.frequency.setValueAtTime.mock.calls).toEqual([[0.965 * 220, 1]]);
    expect(discs[0]?.frequency.linearRampToValueAtTime.mock.calls).toEqual([[220, 1.035]]);
    // The wave of the discs is made once.
    expect(waves).toHaveLength(1);
    expect(waves[0]?.imag[0]).toBe(0);
    expect(waves[0]?.imag[24]).toBeCloseTo(24 ** -0.75, 6);
  });

  it("does nothing without a horn that sounds", () => {
    const { ctx, playing } = renderContext();
    const horn = createOwnHorn(ctx, ctx.destination);
    horn.release();
    horn.cut();
    expect(playing()).toBe(0);
  });
});

describe("REQ-098 the horn of a car of the street", () => {
  it("has the tones of its type in the traffic, and plain ones for a type that is not there", () => {
    HORNS.forEach(({ hz, thin }, type) => {
      expect(discsOf(`street${type}`)).toEqual({ ...discsOf("hatchback"), tones: hz, thin });
    });
    const { hz, thin } = PLAIN;
    expect(discsOf("street99")).toMatchObject({ tones: hz, thin });
    expect(new Set(HORNS.map((_, type) => discsOf(`street${type}`).tones)).size).toBeGreaterThan(1);
  });
});
