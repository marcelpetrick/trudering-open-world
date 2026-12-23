// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: the last free places of the airplane, and when it goes back along them.
import { describe, expect, it } from "vitest";
import { dropPlace, gapTo, keepPlace, lastPlace, newTrail, watch } from "../../../src/plane/escape";

const at = (x: number, y = 0, z = 0) => ({ x, y, z });
/** Flies along x in moves of the given length and keeps the places. */
function along(moves: number, length: number) {
  const trail = newTrail(0, 0, 0);
  for (let i = 0; i < moves; i++) keepPlace(trail, at(i * length), at((i + 1) * length));
  return trail;
}

describe("REQ-057 the trail of free places", () => {
  it("measures the distance between two places", () => {
    expect(gapTo(at(1, 2, 3), at(3, 5, 9))).toBe(7);
  });

  it("starts with the place of the take-off, which is never dropped", () => {
    const trail = newTrail(1, 2, 3);
    expect(lastPlace(trail)).toEqual({ x: 1, y: 2, z: 3 });
    dropPlace(trail);
    expect(lastPlace(trail)).toEqual({ x: 1, y: 2, z: 3 });
    expect(trail.count).toBe(1);
  });

  it("keeps a place before the next move leads more than 0.35 m away", () => {
    // Moves of 0.1 m: every third place.
    const trail = along(10, 0.1);
    const kept = [];
    while (trail.count > 1) {
      kept.push(Number(lastPlace(trail).x.toFixed(6)));
      dropPlace(trail);
    }
    expect(kept).toEqual([0.9, 0.6, 0.3]);
  });

  it("keeps every place of long moves, so nothing solid fits between two of them", () => {
    const trail = along(4, 1);
    expect(trail.count).toBe(4);
    expect(lastPlace(trail).x).toBe(3);
    dropPlace(trail);
    expect(lastPlace(trail).x).toBe(2);
  });

  it("forgets the oldest places after 64", () => {
    const trail = along(100, 1);
    expect(trail.count).toBe(64);
    for (let i = 0; i < 100; i++) dropPlace(trail);
    expect(trail.count).toBe(1);
    expect(lastPlace(trail).x).toBe(36);
  });
});

describe("REQ-057 the airplane that hangs", () => {
  /** Steps until the way back starts; Infinity if it never does. */
  function wait(speed: number, ahead: number) {
    const trail = newTrail(0, 0, 0);
    for (let step = 1; step <= 600; step++) {
      watch(trail, at(speed * step), ahead);
      if (trail.back > 0) return step;
    }
    return Infinity;
  }

  it("goes 3 m back after 14 steps within 0.6 m", () => {
    expect(wait(0, 1)).toBe(15);
    expect(wait(0.04, 1)).toBe(15);
    expect(wait(0.05, 1)).toBe(Infinity);
    const trail = newTrail(0, 0, 0);
    for (let step = 0; step < 15; step++) watch(trail, at(0), 1);
    expect(trail.back).toBe(3);
    // It goes on until the way back is done.
    watch(trail, at(5), 1);
    expect(trail.back).toBe(3);
  });

  it("allows a slow flight with half a touch stick", () => {
    expect(wait(0.03, 0.5)).toBe(Infinity);
    expect(wait(0.03, 1)).toBe(15);
  });

  it("leaves a plane alone that hovers or flies backwards, also on its way back", () => {
    expect(wait(0, 0)).toBe(Infinity);
    expect(wait(0, -1)).toBe(Infinity);
    const trail = newTrail(0, 0, 0);
    for (let step = 0; step < 15; step++) watch(trail, at(0), 1);
    watch(trail, at(0), 0);
    expect(trail.back).toBe(0);
    for (let step = 0; step < 14; step++) watch(trail, at(0), 1);
    expect(trail.back).toBe(0);
  });
});
