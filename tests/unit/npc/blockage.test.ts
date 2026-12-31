// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: which streets nobody gets through, and for how long the drivers believe it.
import { describe, expect, it } from "vitest";
import { CLOSED_SECONDS, createBlockages } from "../../../src/npc/blockage";
import { graphOf, lane } from "./fixtures";

const wreck = { x: 0, z: -150 };

/** Lane 0 leads to 1 only, 4 to 1 or 2; 1 goes on to 3, 2 ends. Each is 100 m long. */
function streets() {
  const north = (x: number, from: number) => [[x, -from] as const, [x, -from - 100] as const];
  return graphOf([
    lane(north(0, 0), 50, [1], { to: 0 }),
    lane(north(0, 100), 50, [3], { to: 1 }),
    lane(north(20, 100), 50, [], { to: 2 }),
    lane(north(0, 200), 50, [], { to: 2 }),
    lane(north(20, 0), 50, [1, 2], { to: 0 }),
  ]);
}

function closed() {
  const known = createBlockages(streets());
  known.know(wreck);
  known.close(wreck, 1, 50);
  return known;
}

describe("blocked streets (REQ-028)", () => {
  it("knows a thing once somebody has stood before it, also when it moves a little", () => {
    const known = createBlockages(streets());
    expect(known.isKnown(wreck)).toBe(false);
    known.know(wreck);
    known.know({ x: 1, z: -150 });
    expect([wreck, { x: 1.4, z: -150 }, { x: 1.6, z: -150 }].map(known.isKnown)).toEqual([
      true,
      true,
      false,
    ]);
    expect(known.any).toBe(false);
  });

  it("closes the lane and all from which every way leads into it", () => {
    const known = closed();
    expect([0, 1, 2, 3, 4].map(known.isShut)).toEqual([true, true, false, false, false]);
    expect(known.any).toBe(true);
    // Up to the thing, up to the end of the lane before it, and past the thing.
    expect([known.roadLeft(1, 20), known.roadLeft(0, 20)]).toEqual([30, 80]);
    expect([known.roadLeft(1, 60), known.roadLeft(4, 20)]).toEqual([Infinity, Infinity]);
  });

  it("closes nothing for a thing that nobody knows", () => {
    const known = createBlockages(streets());
    known.close(wreck, 1, 50);
    expect(known.any).toBe(false);
  });

  it("takes the nearest one of two things on a lane", () => {
    const known = closed();
    const second = { x: 0, z: -130 };
    known.know(second);
    known.close(second, 1, 30);
    expect(known.roadLeft(1, 20)).toBe(10);
  });

  it("opens the street when the thing is gone", () => {
    const known = closed();
    known.see(() => [wreck], 1);
    expect(known.isShut(0)).toBe(true);
    known.see(() => [], 1);
    expect([known.any, known.isShut(0), known.isKnown(wreck)]).toEqual([false, false, false]);
    // What closed nothing goes, too.
    known.know(wreck);
    known.see(() => [], 1);
    expect(known.isKnown(wreck)).toBe(false);
  });

  it(`has somebody look again after ${CLOSED_SECONDS} s`, () => {
    const known = closed();
    known.see(() => [wreck], CLOSED_SECONDS - 1);
    // Another one stands before it: the time starts again.
    known.close(wreck, 1, 50);
    known.see(() => [wreck], CLOSED_SECONDS - 1);
    expect(known.isShut(1)).toBe(true);
    known.see(() => [wreck], 1);
    expect([known.isShut(1), known.isKnown(wreck)]).toEqual([false, true]);
  });
});
