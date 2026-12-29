// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: a time of the race as a clock, in the numbers of each language.
import { expect, it } from "vitest";
import { raceTime } from "../../../../src/modes/cityRace/time";
import { words } from "../../../../src/text/words";

it.each([
  ["nothing", 0, 1, "0:00.0"],
  ["less than ten seconds", 9.96, 2, "0:09.96"],
  ["a round to the next second", 9.96, 1, "0:10.0"],
  ["a round to the next minute", 59.996, 2, "1:00.00"],
  ["just below it", 59.994, 2, "0:59.99"],
  ["a race", 261.2546, 3, "4:21.255"],
  ["full seconds", 61.4, 0, "1:01"],
  ["more than an hour", 3661.5, 1, "61:01.5"],
])("writes %s", (_name, seconds, digits, text) => {
  expect(raceTime(seconds, digits, words("en"))).toBe(text);
});

it("uses the point or comma of the language", () => {
  const all = (["en", "de", "hr", "zh"] as const).map((one) => raceTime(65.25, 2, words(one)));
  expect(all).toEqual(["1:05.25", "1:05,25", "1:05,25", "1:05.25"]);
});
