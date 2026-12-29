// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-021: which traffic lights stand on a mast with an arm over the road (A-362).
import { describe, expect, it } from "vitest";
import { buildFurniture, emptyStreetLife, type SignalRecord } from "../../../src/street/furniture";
import { armOf } from "../../../src/street/instances";
import type { StreetLifeData } from "../../../src/street";
import { worldJson } from "../worldFile";

const light = (x: number, change: Partial<SignalRecord> = {}): SignalRecord => ({
  // The traffic drives along +x, so the lenses look to -x; its left is -z.
  ...{ x, z: 0, heading: Math.PI, kind: "car", group: 0 },
  ...change,
});
/** A stop line from `near` to `far` metres to the left of the light. */
const line = (near: number, far: number, x = 0) => ({
  w: 0.5,
  p: [
    [x, -near],
    [x, -far],
  ] as [number, number][],
});

describe("the arm of a traffic light", () => {
  it("reaches over one lane, or to the middle of a wide road, and not away from the road", () => {
    const signals = [light(0)];
    const arm = (...markings: StreetLifeData["markings"]) => armOf(light(0), { signals, markings });
    expect(arm(line(1, 3.5))).toBe(2.4);
    expect(arm(line(1, 10))).toBe(5.5);
    expect(arm(line(-4, -1))).toBe(0);
    // Nearest first; no line, a thin one, a long bent one and one along the road do not count.
    expect(arm(line(1, 10, 6), line(1, 3.5))).toBe(2.4);
    expect(arm(line(1, 3.5), line(1, 10, 6))).toBe(2.4);
    expect(arm()).toBe(0);
    expect(arm({ ...line(1, 3.5), w: 0.12 })).toBe(0);
    expect(arm({ w: 0.5, p: [...line(1, 3.5).p, [3, 0]] })).toBe(0);
    expect(arm({ w: 0.5, p: [[-2, -1], [2, -1]] })).toBe(0); // prettier-ignore
  });

  it("is on the last light of a row, never on one for people", () => {
    const markings = [line(1, 3.5), line(1, 3.5, 6)];
    const [first, last] = [light(0), light(6)];
    const person = light(9, { kind: "ped" });
    // Lights of the other direction, of a street far aside and of the next junction are no row.
    const others = [light(9, { heading: 0 }), light(9, { z: 20 }), light(30)];
    const signals = [first, last, person, ...others];
    const arms = [first, last, person].map((one) => armOf(one, { signals, markings }));
    expect(arms).toEqual([0, 2.4, 0]);
  });

  it("stands at 104 approaches of the shipped map, 29 of them wide", () => {
    const street = worldJson("streetlife.json") as StreetLifeData;
    const arms = street.signals.map((one) => armOf(one, street));
    expect([0, 2.4, 5.5].map((arm) => arms.filter((one) => one === arm).length)).toEqual([
      268, 75, 29,
    ]);
  });

  it("carries a second head over the road, higher than a bus", () => {
    const { lenses } = buildFurniture(
      { ...emptyStreetLife(), signals: [light(0, { arm: 5.5 })] },
      () => 10,
    );
    expect(lenses.map(({ kind }) => kind)).toEqual([
      ...["red", "amber", "green"],
      ...["red", "amber", "green"],
    ]);
    expect(lenses.map(({ y }) => +(y - 10).toFixed(2))).toEqual([
      3.62, 3.25, 2.88, 5.77, 5.4, 5.03,
    ]);
    expect(lenses.map(({ z }) => +z.toFixed(2))).toEqual([0, 0, 0, -5.5, -5.5, -5.5]);
  });
});
