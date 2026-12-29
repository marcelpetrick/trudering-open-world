// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the text of a recorded run holds every number, and a difference names its place.
import { describe, expect, it } from "vitest";
import {
  columnOf,
  difference,
  firstOther,
  leaves,
  textOf,
  type Still,
} from "../../perf/recordedText.ts";

const still = (step: number, change: Readonly<Record<string, unknown>> = {}): Still => ({
  step,
  state: {
    mode: "walk",
    walker: { x: 1.23456, z: -2, speed: 1, stride: { feet: [{ x: 1 }, { x: 2 }] } },
    car: { x: 50, z: 60, speed: 10 },
    damage: { health: 87.5 },
    traffic: [
      { id: 1, speed: 3 },
      { id: 2, speed: 4 },
    ],
    people: [{ id: 7 }],
    broken: [],
    ...change,
  },
});
const table = (text: string) =>
  text
    .trimEnd()
    .split("\n")
    .map((line) => line.split("\t"));
/** One column of a text, from the top. */
const column = (text: string, name: string) => {
  const [head = [], ...rows] = table(text);
  return rows.map((row) => row[head.indexOf(name)]);
};

describe("the values of a state", () => {
  it("have their way as a name, and 0 is the same as -0", () => {
    expect(leaves({ a: [{ b: 0.1 }, null], c: "x", d: undefined, e: true, f: -0, g: [] })).toEqual([
      ["a.0.b", 0.1],
      ["a.1", null],
      ["c", "x"],
      ["e", true],
      ["f", 0],
      ["g", "empty"],
    ]);
    expect(leaves({})).toEqual([]);
  });

  it("share a column by the first two names of the way", () => {
    expect(
      ["mode", "traffic.13.speed", "walker.stride.feet.0.x", "wear.-1.dent"].map(columnOf),
    ).toEqual(["mode", "traffic.speed", "walker.stride", "wear.dent"]);
  });
});

describe("the text", () => {
  it("shows the player on foot and in the car, rounded, and counts the others", () => {
    const driven = still(60, { mode: "car", police: [null, { x: 1 }], broken: [{ kind: "tree" }] });
    const [head, ...rows] = table(textOf([still(0), driven]));
    expect(head?.slice(0, 10)).toEqual([
      "step",
      "mode",
      "x",
      "z",
      "kmh",
      "health",
      "cars",
      "persons",
      "patrols",
      "breaks",
    ]);
    expect(rows[0]?.slice(0, 10)).toEqual([
      "0",
      "walk",
      "1.23",
      "-2.00",
      "3.6",
      "88",
      "2",
      "1",
      "0",
      "0",
    ]);
    expect(rows[1]?.slice(0, 10)).toEqual([
      "60",
      "car",
      "50.00",
      "60.00",
      "36.0",
      "=",
      "=",
      "=",
      "1",
      "1",
    ]);
  });

  it("has a hash of digits for each kind of value, = for the one above and - for none", () => {
    const text = textOf([still(0), still(60, { race: { next: 1 } }), still(120)]);
    const cars = column(text, "traffic.speed");
    expect(cars[0]).toMatch(/^\d{7}$/);
    expect(cars.slice(1)).toEqual(["=", "="]);
    expect(column(text, "race.next")).toEqual(["-", expect.stringMatching(/^\d{7}$/), "-"]);
    expect(table(text)[0]?.at(-1)).toBe("all");
    expect(column(text, "all")).toEqual([
      expect.stringMatching(/^\d{14}$/),
      expect.stringMatching(/^\d{14}$/),
      column(text, "all")[0],
    ]);
  });

  it("changes with the last bit of a number", () => {
    const [one, other] = [0.1 + 0.2, 0.3].map((speed) =>
      textOf([still(0, { traffic: [{ id: 1, speed }] })]),
    ) as [string, string];
    expect(column(one, "traffic.speed")).not.toEqual(column(other, "traffic.speed"));
    expect(column(one, "traffic.id")).toEqual(column(other, "traffic.id"));
    expect(column(one, "all")).not.toEqual(column(other, "all"));
  });
});

describe("a difference", () => {
  const before = [still(0), still(60), still(120)];
  const stored = textOf(before);
  const faster = {
    traffic: [
      { id: 1, speed: 3 },
      { id: 2, speed: 4.000001 },
    ],
  };

  it("is none between equal runs", () => {
    expect(difference(stored, [still(0), still(60), still(120)], before)).toBeUndefined();
  });

  it("names the first step and the column, and the one value when the old numbers are there", () => {
    const now = [still(0), still(60, faster), still(120, { mode: "car" })];
    expect(difference(stored, now)).toMatch(
      /^step 60: traffic\.speed was \d{7} and is \d{7}\. Columns that differ: traffic\.speed$/,
    );
    expect(difference(stored, now, before)).toBe(
      "step 60: traffic.1.speed was 4 and is 4.000001. Columns that differ: traffic.speed",
    );
    // Old numbers of another text say nothing about this one.
    expect(difference(stored, now, [still(0), still(60), still(180)])).toBe(
      difference(stored, now),
    );
  });

  it("goes on in the lines below, where = stands for the value above", () => {
    const now = [still(0), still(60), still(120, { mode: "car" })];
    expect(difference(stored, now)).toBe(
      "step 120: mode was walk and is car. Columns that differ: mode, x, z, kmh",
    );
  });

  it("is also a value that comes or goes, and a run that is longer or shorter", () => {
    const more = [still(0), still(60, { race: { next: 1 } }), still(120)];
    expect(difference(stored, more)).toMatch(/^step 60: race\.next was - and is \d{7}\./);
    expect(difference(textOf(more), before, more)).toMatch(
      /^step 60: race\.next was 1 and is not there\./,
    );
    expect(difference(stored, before.slice(0, 2))).toBe("step 120: only the stored run has it");
    expect(difference(stored, [...before, still(180)])).toBe("step 180: only the new run has it");
    expect(difference("", before)).toBe("step 0: only the new run has it");
  });

  it("is told apart from another form of the same text", () => {
    expect(difference(`${stored}\n`, before)).toBe("the same values, but another form of the text");
  });

  it("between two states is the first value in their order", () => {
    expect(firstOther({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 })).toBe("b was 2 and is 3");
    expect(firstOther({ a: 1 }, { a: 1, c: null })).toBe("c was not there and is null");
    expect(firstOther({ a: 1 }, { a: 1 })).toBe("nothing");
  });
});
