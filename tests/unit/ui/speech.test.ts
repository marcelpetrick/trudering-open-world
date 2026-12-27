// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: the way of a spoken line to its subtitle, and who has a bubble of their own.
import { afterEach, expect, it, vi } from "vitest";
import { showSpeech, speakersOf, speech } from "../../../src/ui/speech";

afterEach(() => showSpeech(undefined));

it("passes the lines on while the subtitles are there, and drops them before and after", () => {
  const target = { say: vi.fn(), hush: vi.fn() };
  const at = { x: 1, z: 2 };
  expect(() => speech.say("Hey!", at)).not.toThrow();
  expect(() => speech.hush()).not.toThrow();
  showSpeech(target);
  speech.say("Mein Lack!", at, { seconds: 3 });
  speech.hush();
  showSpeech(undefined);
  speech.say("Hey!", at);
  speech.hush();
  expect(target.say.mock.calls).toEqual([["Mein Lack!", at, { seconds: 3 }]]);
  expect(target.hush).toHaveBeenCalledTimes(1);
});

it("lists the house, the figure of the player and the officers, each at a place of its own", () => {
  const officer = { x: 4, z: 5, line: "Zack!" };
  const silent = { x: 6, z: 7, line: undefined };
  const figure = { x: 1, z: 2, line: "Aua!" };
  expect(speakersOf({ arrest: { officers: [] }, arrested: undefined }, undefined)).toEqual([
    { line: undefined, at: undefined },
    { line: undefined, at: undefined },
  ]);
  expect(
    speakersOf(
      { arrest: { officers: [silent, officer] }, arrested: figure },
      { says: () => "Psst!" },
    ),
  ).toEqual([
    { line: "Psst!", at: undefined },
    { line: "Aua!", at: figure },
    { line: undefined, at: silent },
    { line: "Zack!", at: officer },
  ]);
});
