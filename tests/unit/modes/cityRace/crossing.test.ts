// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the way of a step over the line of an arch: from both sides, from post to post.
import { describe, expect, it } from "vitest";
import { CITY_COURSE, type CourseGate, type Place } from "../../../../src/modes/cityRace/course";
import { crossing } from "../../../../src/modes/cityRace/crossing";
import { createRng } from "../../../../src/rng";

const at = (x: number, z: number): Place => ({ x, z });

describe("the way over the line of a gate", () => {
  const gate = { x: 10, z: 20, heading: 0, width: 6, road: 4 };
  it.each([
    ["forwards", at(10, 19), at(10, 21), 0.5],
    ["backwards", at(10, 21), at(10, 17), 0.25],
    ["at one post", at(13, 19), at(13, 21), 0.5],
    ["at the other post", at(7, 19), at(7, 21), 0.5],
    ["at an angle, inside on the line only", at(14, 19), at(6, 21), 0.5],
    ["up to the line itself", at(10, 19), at(10, 20), 1],
    ["from the line itself back", at(10, 20), at(10, 19), 0],
  ])("counts %s", (_name, from, to, share) => {
    expect(crossing(gate, from, to)).toBe(share);
  });
  it.each([
    ["beside one post", at(13.01, 19), at(13.01, 21)],
    ["beside the other post", at(6.99, 21), at(6.99, 19)],
    ["at an angle, inside at the end only", at(20, 19), at(10, 21)],
    ["before it", at(10, 18), at(10, 19)],
    ["from the line itself on", at(10, 20), at(10, 21)],
    ["along the line", at(8, 20), at(12, 20)],
    ["without a move", at(10, 20), at(10, 20)],
    ["to a place that is none", at(10, 19), at(NaN, NaN)],
  ])("does not count %s", (_name, from, to) => {
    expect(crossing(gate, from, to)).toBeUndefined();
  });

  it("turns with the gate", () => {
    const east = { x: 0, z: 0, heading: Math.PI / 2, width: 10, road: 6 };
    expect(crossing(east, at(-1, 4), at(3, 4))).toBeCloseTo(0.25);
    expect(crossing(east, at(3, -4), at(-1, -4))).toBeCloseTo(0.75);
    expect(crossing(east, at(-1, 5.1), at(3, 5.1))).toBeUndefined();
  });
});

describe.each(CITY_COURSE.gates.map((gate, index) => [index, gate] as const))(
  "arch %i of the course",
  (_index, gate) => {
    const [sin, cos] = [Math.sin(gate.heading), Math.cos(gate.heading)];
    /** A straight way of 2 m over the line, so far beside the middle (m), from both sides. */
    const counts = (across: number) =>
      [-1, 1].map((side) => {
        const from = (along: number) =>
          at(gate.x + along * sin + across * cos, gate.z + along * cos - across * sin);
        return crossing(gate, from(side), from(-side)) !== undefined;
      });

    it("counts everything between the posts, also on the sidewalks, and nothing beside them", () => {
      for (const across of [0, gate.road / 2 + 0.5, 4.7])
        for (const side of [-1, 1]) expect(counts(side * across)).toEqual([true, true]);
      for (const across of [4.8, 5.3, 12])
        for (const side of [-1, 1]) expect(counts(side * across)).toEqual([false, false]);
    });
  },
);

/** Gates in every direction, and ways whose crossing is known before: a point of the line, and a direction. */
function samples(seed: number, count: number) {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => {
    const gate: CourseGate = {
      ...{ x: rng.range(-900, 900), z: rng.range(-900, 900) },
      ...{ heading: rng.range(-Math.PI, Math.PI), width: rng.range(7, 11), road: 6 },
    };
    const place = (along: number, across: number) =>
      at(
        gate.x + along * Math.sin(gate.heading) + across * Math.cos(gate.heading),
        gate.z + along * Math.cos(gate.heading) - across * Math.sin(gate.heading),
      );
    const side = rng.next() < 0.5 ? -1 : 1;
    const [before, behind] = [rng.range(0.01, 1), rng.range(0.01, 1)];
    return { gate, place, side, before, behind, slant: rng.range(-3, 3), rng };
  });
}

describe.each([1, 20261229, 4_000_000_000])("any gate and any way, seed %i", (seed) => {
  it("counts each way through a point between the posts once, from both sides, with its share", () => {
    for (const { gate, place, side, before, behind, slant, rng } of samples(seed, 500)) {
      const across = (rng.range(-0.999, 0.999) * gate.width) / 2;
      const from = place(-side * before, across - slant * before);
      const to = place(side * behind, across + slant * behind);
      const share = crossing(gate, from, to) as number;
      expect(share).toBeCloseTo(before / (before + behind), 6);
      expect(share + (crossing(gate, to, from) as number)).toBeCloseTo(1, 9);
      // In two steps instead of one it counts in one of the two, never in both.
      const cut = rng.range(0.01, 0.99);
      const middle = at(from.x + cut * (to.x - from.x), from.z + cut * (to.z - from.z));
      const halves = [crossing(gate, from, middle), crossing(gate, middle, to)];
      expect(halves.filter((half) => half !== undefined)).toHaveLength(1);
    }
  });

  it("counts no way through a point beside the posts, and none that stays on one side", () => {
    for (const { gate, place, side, before, behind, slant, rng } of samples(seed, 500)) {
      const across = (rng.next() < 0.5 ? -1 : 1) * (gate.width / 2 + rng.range(0.001, 30));
      const from = place(-side * before, across - slant * before);
      const to = place(side * behind, across + slant * behind);
      expect(crossing(gate, from, to)).toBeUndefined();
      expect(crossing(gate, to, from)).toBeUndefined();
      expect(crossing(gate, place(side * before, 0), place(side * behind, slant))).toBeUndefined();
    }
  });
});
