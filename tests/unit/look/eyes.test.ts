// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: what all views share looks at the places of all of them.
import { describe, expect, it } from "vitest";
import { nearest, placesOf, travelled } from "../../../src/look/eyes";

const eye = (x: number, z: number) => ({ position: { x, z } });

describe("REQ-104 the places that the views look from", () => {
  it("are one place with one view, and the first one comes first", () => {
    expect(placesOf(1, 2)).toEqual([{ x: 1, z: 2 }]);
    expect(placesOf(1, 2, [eye(3, 4), eye(5, 6)])).toEqual([
      { x: 1, z: 2 },
      { x: 3, z: 4 },
      { x: 5, z: 6 },
    ]);
  });

  it("have moved as far as the one that moved the most, and endlessly when a view comes or goes", () => {
    const one = placesOf(0, 0);
    const two = placesOf(0, 0, [eye(100, 0)]);
    expect(travelled([], one)).toBe(Infinity);
    expect(travelled(one, one)).toBe(0);
    expect(travelled(two, placesOf(1, 0, [eye(103, 4)]))).toBe(5);
    expect(travelled(one, two)).toBe(Infinity);
    expect(travelled(two, one)).toBe(Infinity);
  });

  it("give the distance from the nearest one", () => {
    const places = placesOf(0, 0, [eye(100, 0)]);
    const from = (x: number) => nearest(places, (place) => Math.abs(place.x - x));
    expect([from(10), from(95)]).toEqual([10, 5]);
  });
});
