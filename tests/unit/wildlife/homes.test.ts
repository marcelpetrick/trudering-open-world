// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: where the wild animals live in one visit.
import { describe, expect, it } from "vitest";
import { makeHomes, visitSeed, type Home } from "../../../src/wildlife/homes";
import type { Spot } from "../../../src/wildlife/places";
import { distanceTo, squareWood, trunksAt, woodOf } from "./woods";

const big = squareWood(1200);
const free = trunksAt();
const of = (homes: readonly Home[], wanted: Home["kind"]) =>
  homes.filter(({ kind }) => kind === wanted);
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);
/** The least distance between two homes of a list, or between the homes of two lists. */
const least = (homes: readonly Spot[], others = homes) =>
  Math.min(...homes.flatMap((a) => others.flatMap((b) => (a === b ? [] : [apart(a, b)]))));
const seeds = Array.from({ length: 300 }, (_, seed) => seed);
const visits = seeds.map((seed) => makeHomes(big, seed, free));

describe("REQ-092 the homes of the wild animals", () => {
  it("are the same for the same seed, and others at another visit", () => {
    expect(makeHomes(big, 7, free)).toEqual(visits[7]);
    const places = new Set(visits.slice(0, 20).map((homes) => `${homes[0]?.x} ${homes[0]?.z}`));
    expect(places.size).toBe(20);
  });

  it("keep the herds apart, and the wolves far from each other and from the fawns", () => {
    for (const homes of visits.slice(0, 40)) {
      const [fawns, wolves] = [of(homes, "fawn"), of(homes, "wolf")];
      expect(fawns).toHaveLength(90);
      expect(least(fawns)).toBeGreaterThanOrEqual(85);
      expect(least(wolves)).toBeGreaterThanOrEqual(400);
      expect(least(wolves, fawns)).toBeGreaterThanOrEqual(60);
    }
  });

  it("have one, two or three fawns, and one wolf at half of five homes", () => {
    const sizes = visits.flatMap((homes) => of(homes, "fawn").map(({ spots }) => spots.length));
    const share = (size: number) => sizes.filter((one) => one === size).length / sizes.length;
    expect(share(1)).toBeCloseTo(0.3, 1);
    expect(share(2)).toBeCloseTo(0.45, 1);
    expect(share(3)).toBeCloseTo(0.25, 1);
    const wolves = visits.map((homes) => of(homes, "wolf"));
    expect(wolves.flat().every(({ spots }) => spots.length === 1)).toBe(true);
    const counts = wolves.map(({ length }) => length);
    expect(Math.max(...counts)).toBe(5);
    expect(counts.reduce((sum, count) => sum + count, 0) / counts.length).toBeCloseTo(2.5, 0);
  });

  it("have a place for each animal: the first at the home, the others 2 to 4 m from it", () => {
    for (const { x, z, spots } of (visits[1] as readonly Home[]).filter(
      ({ kind }) => kind === "fawn",
    )) {
      expect(spots[0]).toEqual({ x, z });
      for (const spot of spots.slice(1)) {
        expect(apart(spot, { x, z })).toBeGreaterThanOrEqual(2);
        expect(apart(spot, { x, z })).toBeLessThanOrEqual(4);
      }
      expect(
        Math.min(...spots.flatMap((a) => spots.flatMap((b) => (a === b ? [] : [apart(a, b)])))),
      ).toBeGreaterThanOrEqual(1.5);
    }
  });

  it("lie clear of the trunks", () => {
    // A trunk in the middle of every second cell, and one beside the middle of the others.
    const trunks = Array.from({ length: 900 }, (_, index) => {
      const [column, row] = [index % 30, Math.floor(index / 30)];
      return { x: 4 * column + 2 + ((column + row) % 2 ? 1.7 : 0), z: 4 * row + 2 };
    });
    const collider = trunksAt(...trunks);
    const small = woodOf(Array.from({ length: 30 }, () => "#".repeat(30)));
    // 1.7 m from the middle of the trunk are 1.45 m from its bark.
    expect(makeHomes(small, 1, collider)).toEqual([]);
    const open = trunksAt(...trunks.map((trunk) => ({ ...trunk, x: trunk.x + 0.1 })));
    const homes = makeHomes(small, 1, open);
    expect(homes.length).toBeGreaterThan(0);
    for (const { spots } of homes) {
      for (const { x, z } of spots) expect(open.clearance(x, z, 2)).toBeGreaterThanOrEqual(0.6);
    }
  });

  it("have fewer animals where there is no room for more, and none across a gap in the wood", () => {
    // One cell: a home in its middle, and only the corners are 2 m away.
    const sizes = new Set(
      seeds.flatMap((seed) =>
        makeHomes(woodOf(["#"]), seed, free).map(({ spots }) => spots.length),
      ),
    );
    expect(sizes).toEqual(new Set([1, 2, 3]));
    // A ring of trunks round the cell, 1 m from each other.
    const ring = [0, 1, 2, 3, 4].flatMap((at) => [
      ...[
        { x: at, z: 0 },
        { x: at, z: 4 },
      ],
      ...[
        { x: 0, z: at },
        { x: 4, z: at },
      ],
    ]);
    const tight = trunksAt(...ring);
    for (const seed of seeds) {
      expect(makeHomes(woodOf(["#"]), seed, tight)[0]?.spots).toHaveLength(1);
      // The two cells touch at the corner (4, 4). The way to the other one leads right through it.
      const [home] = makeHomes(woodOf(["#.", ".#"]), seed, free) as [Home];
      for (const spot of home.spots.filter(({ x }) => x < 4 !== home.x < 4)) {
        expect(distanceTo([home, spot], { x: 4, z: 4 })).toBeLessThan(0.1);
      }
    }
  });

  it("are new at each visit, unless the address or a test sets the seed", () => {
    expect(visitSeed("?seed=7", false, () => 0.5)).toBe(7);
    expect(visitSeed("?seed=7", true, () => 0.5)).toBe(7);
    expect(visitSeed("?npc=1", true, () => 0.5)).toBe(1);
    expect(visitSeed("", false, () => 0.5)).toBe(2 ** 31);
    // What is no whole number does not count.
    expect(visitSeed("?seed=wolf", false, () => 0.25)).toBe(2 ** 30);
    expect(visitSeed("?seed=", false, () => 0.25)).toBe(2 ** 30);
  });
});
