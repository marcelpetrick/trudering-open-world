// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import type { Contact } from "../../../src/crows/flight";
import { createTouch } from "../../../src/crows/obstacles";
import { readPitches } from "../../../src/crows/pitches";
import { FLOODLIGHT, goalSize, type GoalSite } from "../../../src/street/furniture";

const GOALS: GoalSite[] = [
  [45, 0, Math.PI, 7.32],
  [-45, 0, 0, 7.32],
  // In a school yard far away.
  [900, 0, 0, 3],
];
const { height } = goalSize(7.32);
const free = { touch: () => 0, contact: { depth: 0, nx: 0, ny: 0, nz: 0 } };
const make = (solids: { touch: () => number; contact: Contact } = free) =>
  createTouch({
    ...{ goals: GOALS, masts: [[0, 40, 0]], pitches: readPitches(GOALS), solids },
    groundAt: () => 100,
  });

describe("what the crows fly around (REQ-070)", () => {
  it("is a goal: the way out is up, to the front, to the back or to a side", () => {
    const touch = make();
    const above = touch(46, 100 + height + 0.3, 0, 0.5);
    expect(above?.depth).toBeCloseTo(0.2, 9);
    expect(above).toMatchObject({ nx: 0, ny: 1, nz: 0 });
    // This goal looks to -x, and its net hangs behind it, from x = 45 to x = 47.
    const front = touch(44.8, 101, 0, 0.5);
    expect(front?.depth).toBeCloseTo(0.3, 9);
    expect(front?.nx).toBeCloseTo(-1, 9);
    expect(front?.ny).toBe(0);
    expect(front?.nz).toBeCloseTo(0, 9);
    expect(touch(47.2, 101, 0, 0.5)?.nx).toBeCloseTo(1, 9);
    expect(touch(44.4, 101, 0, 0.5)).toBeUndefined();
    for (const side of [1, -1]) {
      const hit = touch(46, 101, side * 4, 0.5);
      expect(hit?.depth).toBeCloseTo(0.16, 9);
      expect(hit?.nz).toBeCloseTo(side, 9);
    }
    // Exactly in the middle there is still one way out.
    expect(Math.abs(touch(46, 101, 0, 0.5)?.nx ?? 0)).toBeCloseTo(1, 9);
  });

  it("is a goal for small children: out of its middle the way is to a side", () => {
    // It is 0.8 m wide and 1 m deep, so a side is nearer than the front.
    const mini: GoalSite = [10, 0, 0, 0.8];
    const touch = createTouch({
      ...{ goals: [mini], masts: [], pitches: readPitches(GOALS), solids: free },
      groundAt: () => 100,
    });
    const hit = touch(9.5, 100.5, 0, 0.3);
    expect(hit?.depth).toBeCloseTo(0.7, 9);
    expect(hit).toMatchObject({ nx: 0, ny: 0, nz: -1 });
  });

  it("is a mast up to its top, and nothing beside it, above it or far from the pitches", () => {
    const touch = make();
    expect(touch(0.5, 110, 40, 0.5)?.nx).toBeCloseTo(1, 9);
    expect(touch(0, 110, 40.5, 0.5)?.nz).toBeCloseTo(1, 9);
    expect(touch(0, 110, 40, 0.5)).toBeDefined();
    expect(touch(1, 110, 40, 0.5)).toBeUndefined();
    expect(touch(0, 100 + FLOODLIGHT.height + 0.6, 40, 0.5)).toBeUndefined();
    expect(touch(900, 101, 0, 0.5)).toBeUndefined();
  });

  it("is what the airplane feels, unless a goal is deeper in the way", () => {
    const contact = { depth: 0.25, nx: 0, ny: 0, nz: 1 };
    const touch = make({ touch: () => 0.25, contact });
    expect(touch(500, 101, 0, 0.5)).toEqual(contact);
    expect(touch(500, 101, 0, 0.5)).not.toBe(contact);
    expect(touch(46, 100 + height + 0.3, 0, 0.5)).toEqual(contact);
    expect(touch(46, 100 + height, 0, 0.5)?.ny).toBe(1);
  });
});
