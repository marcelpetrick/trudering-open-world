// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: the size of the marks on the big map, and the room between marks that lie close together.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plateSize } from "../../../src/map/markPen";
import { follow, markFactor, spreadMarks, thinOut } from "../../../src/map/marks";
import type { Spot } from "../../../src/map/network";
import { readWorldArea, type WorldShape } from "../../../src/game/worldArea";
import { parseShops } from "../../../src/missions/places";
import { parseStreetLife } from "../../../src/street";

const world = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(`../../../web/public/world/turnerschule/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
const places = parseShops(world("shops"));
const stops = parseStreetLife(world("streetlife")).busStops;
const { bounds } = readWorldArea(world("manifest") as WorldShape);
const WIDE = { xMin: -1000, xMax: 1000, zMin: -1000, zMax: 1000 };
/** The widest view of a phone and of a desktop, and closer ones up to the closest. */
const SCALES = [0.071, 0.163, 0.5, 1, 4];
/** The outer size of a plate at a scale (pixels). */
const outer = (scale: number) => plateSize(markFactor(scale));
/** The distances between all pairs, in pixels. */
const distances = (spots: readonly Spot[], scale: number) =>
  spots.flatMap((one, index) =>
    spots.slice(index + 1).map(({ x, z }) => Math.hypot(x - one.x, z - one.z) * scale),
  );
const moved = (spots: readonly Spot[], scale: number, apart: number) =>
  spreadMarks(spots, scale, apart, bounds).map(([dx, dy], index) => {
    const { x, z } = spots[index] as Spot;
    return { x: x + dx / scale, z: z + dy / scale };
  });

describe("the size of the marks", () => {
  it("grows with the zoom between two limits", () => {
    expect([0.1, 0.25, 0.5, 1, 4].map(markFactor)).toEqual([1, 1, 1.15, 1.3, 1.3]);
  });

  it("goes down with the map in the widest views of a phone, but the letters stay readable", () => {
    expect(markFactor(0.08)).toBeCloseTo(0.8, 9);
    expect(markFactor(0.0999)).toBeCloseTo(1, 2);
    expect(markFactor(0.071)).toBeCloseTo(0.71, 9);
    expect([0.069, 0.05, 0.01].map(markFactor)).toEqual([0.7, 0.7, 0.7]);
  });

  it("leaves more shops at their place in the widest view", () => {
    const shifted = (size: number) =>
      spreadMarks(places, 0.071, size + 0.5, bounds).map((shift) => Math.hypot(...shift));
    const [before, after] = [shifted(plateSize(1)), shifted(outer(0.071))];
    expect(Math.max(...after)).toBeLessThan(0.75 * Math.max(...before));
    const lines = (shifts: readonly number[]) => shifts.filter((shift) => shift > 4).length;
    expect(lines(before) - lines(after)).toBeGreaterThanOrEqual(10);
  });
});

describe("marks that lie close together", () => {
  it("part by the same way, only as far as they must", () => {
    const spots = [
      { x: 0, z: 0 },
      { x: 3, z: 4 },
      { x: 90, z: 0 },
    ];
    // Two pixels per metre: the first two are 10 pixels apart.
    const [first, second, third] = spreadMarks(spots, 2, 20, WIDE);
    expect(first).toEqual([expect.closeTo(-3, 9), expect.closeTo(-4, 9)]);
    expect(second).toEqual([expect.closeTo(3, 9), expect.closeTo(4, 9)]);
    expect(third).toEqual([0, 0]);
  });

  it("stay inside the world, but never leave a true place for its edge", () => {
    const edge = { xMin: 0, xMax: 100, zMin: 0, zMax: 100 };
    const pair = [
      { x: 90, z: 50 },
      { x: 95, z: 50 },
    ];
    const xs = spreadMarks(pair, 1, 20, edge).map(([dx], index) => (pair[index]?.x ?? 0) + dx);
    // The second one lies closer to the edge than half a mark, so it stays; the first one gives way.
    expect(xs[1]).toBe(95);
    expect(xs[0]).toBeCloseTo(75, 3);
    expect(spreadMarks([{ x: 2, z: 99 }], 1, 20, edge)).toEqual([[0, 0]]);
  });

  it("part also from the very same place", () => {
    const spots = [
      { x: 5, z: 5 },
      { x: 5, z: 5 },
      { x: 5, z: 5 },
    ];
    for (const gap of distances(moved(spots, 1, 20), 1)) expect(gap).toBeGreaterThan(19.5);
  });

  it.each(SCALES)("does not cover another shop of the town at %d pixels per metre", (scale) => {
    const shifts = spreadMarks(places, scale, outer(scale) + 0.5, bounds);
    const free = moved(places, scale, outer(scale) + 0.5);
    expect(Math.min(...distances(free, scale))).toBeGreaterThanOrEqual(outer(scale));
    expect(Math.max(...shifts.map(([dx, dy]) => Math.hypot(dx, dy)))).toBeLessThan(34);
    // The same places again: nothing moves while the map is dragged.
    expect(spreadMarks(places, scale, outer(scale) + 0.5, bounds)).toEqual(shifts);
    // The widest view ends at the world: no plate is pushed over that edge. One whose true place is
    // closer to it than half a plate gets no closer.
    const half = outer(scale) / 2 / scale;
    free.forEach(({ x, z }, index) => {
      const place = places[index] as Spot;
      expect(x).toBeGreaterThanOrEqual(Math.min(bounds.xMin + half, place.x) - 1e-9);
      expect(x).toBeLessThanOrEqual(Math.max(bounds.xMax - half, place.x) + 1e-9);
      expect(z).toBeGreaterThanOrEqual(Math.min(bounds.zMin + half, place.z) - 1e-9);
      expect(z).toBeLessThanOrEqual(Math.max(bounds.zMax - half, place.z) + 1e-9);
    });
  });

  it("covers no other shop at any scale between the widest and the closest view", () => {
    // From 0.06 to 4 pixels per metre in 60 steps.
    const covered = Array.from(
      { length: 61 },
      (_, step) => 0.06 * (4 / 0.06) ** (step / 60),
    ).filter(
      (scale) =>
        Math.min(...distances(moved(places, scale, outer(scale) + 0.5), scale)) < outer(scale),
    );
    expect(covered).toEqual([]);
  });

  it("stays exactly at its place in the closest view", () => {
    expect(
      spreadMarks(places, 4, outer(4) + 0.5, bounds)
        .flat()
        .every((shift) => shift === 0),
    ).toBe(true);
  });
});

describe("marks that are left out", () => {
  const row = [0, 6, 10, 19, 20].map((x) => ({ x, z: 0, name: `at ${x}` }));

  it("is one that is too close to a mark before it", () => {
    expect(thinOut(row, 1, 10).map(({ name }) => name)).toEqual(["at 0", "at 10", "at 20"]);
    // Closer up there is room for more; one that is left out keeps no room.
    expect(thinOut(row, 2, 10).map(({ x }) => x)).toEqual([0, 6, 19]);
  });

  it("is one below another mark", () => {
    expect(thinOut(row, 1, 5, [{ x: 0, z: 4 }]).map(({ x }) => x)).toEqual([6, 19]);
  });

  it("shows the bus stops of the town without covering, and all of them close up", () => {
    const shown = SCALES.map((scale) => {
      const plates = moved(places, scale, outer(scale) + 0.5);
      const list = thinOut(stops, scale, outer(scale), plates);
      expect(Math.min(...distances(list, scale))).toBeGreaterThanOrEqual(outer(scale));
      const all = list.flatMap((stop) =>
        plates.map(({ x, z }) => Math.hypot(x - stop.x, z - stop.z) * scale),
      );
      expect(Math.min(...all)).toBeGreaterThanOrEqual(outer(scale));
      // A mark that shows stands at a real stop.
      expect(list.every((stop) => stops.includes(stop))).toBe(true);
      return list.length;
    });
    // 80 stops; the two sides of a street often share one mark until the map is closer.
    expect(shown).toEqual([15, 18, 43, 60, 80]);
  });
});

describe("the way to a new place", () => {
  it("takes about a tenth of a second and then ends", () => {
    expect(follow(0, 10, 0.06)).toBeCloseTo(10 * (1 - Math.exp(-1)), 9);
    expect(follow(0, -10, 0.06)).toBeCloseTo(-10 * (1 - Math.exp(-1)), 9);
    expect(follow(0, 10, 0)).toBe(0);
    expect(follow(9.76, 10, 0)).toBe(10);
    expect(follow(9.74, 10, 0)).toBe(9.74);
    expect(follow(0, 10, 5)).toBe(10);
  });
});
