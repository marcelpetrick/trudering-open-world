// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: the rules of the street life that the start code shares: one crash, the language of a
// speaker, and the limits of the short shouts.
import { describe, expect, it } from "vitest";
import {
  createShoutGate,
  gateShouts,
  isPolish,
  otherLine,
  sameCrash,
} from "../../../../src/npc/street/startRules";

describe("REQ-088 one crash", () => {
  it.each([
    [8, false, true],
    [8.1, false, false],
    [8.1, true, true],
    [0, false, true],
  ])("%f s after the last contact, driver outside: %s, the same crash: %s", (since, out, same) => {
    expect(sameCrash(since, out)).toBe(same);
  });
});

describe("REQ-088 the language of a speaker", () => {
  const ids = Array.from({ length: 6000 }, (_, id) => id);

  it("is Polish for one in six, and never changes", () => {
    const polish = ids.filter(isPolish);
    expect(polish.length).toBeGreaterThan(900);
    expect(polish.length).toBeLessThan(1100);
    expect(ids.filter(isPolish)).toEqual(polish);
  });

  it("goes with no simple pattern of the ids", () => {
    const gaps = ids.filter(isPolish).map((id, i, all) => id - (all[i - 1] ?? 0));
    expect(new Set(gaps).size).toBeGreaterThan(10);
  });
});

describe("REQ-088 short shouts", () => {
  it("take the next line when the last one was the same", () => {
    expect([otherLine(4, 3, 24), otherLine(4, 4, 24), otherLine(23, 23, 24)]).toEqual([4, 5, 0]);
  });

  it("sound at most each 0.35 s and at most twice in 1.5 s", () => {
    const sounds = createShoutGate();
    const times = [0, 0.34, 0.35, 0.8, 1.49, 1.5, 1.84, 1.85, 2.9, 3];
    expect(times.filter(sounds)).toEqual([0, 0.35, 1.5, 1.85, 3]);
  });

  it("sound again after a pause, whatever came before", () => {
    const sounds = createShoutGate();
    expect([0, 0.1, 10, 10.35, 10.4].map(sounds)).toEqual([true, false, true, true, false]);
  });
});

describe("REQ-088 the sound of the short shouts", () => {
  it("plays those that the gate lets through, by the time of the event", () => {
    const played: number[] = [];
    const heard = gateShouts<{ readonly time: number }>(({ time }) => played.push(time));
    for (const time of [0, 0.1, 0.35, 0.8, 1.5]) heard({ time });
    expect(played).toEqual([0, 0.35, 1.5]);
    // Each layer of people has a clock of its own, and so a gate of its own.
    gateShouts<{ readonly time: number }>(({ time }) => played.push(time))({ time: 0 });
    expect(played).toHaveLength(4);
  });
});
