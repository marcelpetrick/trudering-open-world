// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: where something that the edge throws back comes down: the rules, on a small made-up map.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { BACK, clearIn, landingPlaces, type LandingWorld } from "../../../src/border/landing";
import { createBorder } from "../../../src/border/shape";

/** The car stands on the line at the north edge and looks out. */
const FROM = { x: 0, z: 996, heading: 0 };
const CAR = { long: 2, wide: 0.9 };
const nowhere = () => false;

const world = (parts: Partial<LandingWorld> = {}): LandingWorld => ({
  border: createBorder([[0, 0, 1000]]),
  grid: createCarCollisionGrid([]),
  inHouse: nowhere,
  groundAt: () => 500,
  onStreet: nowhere,
  isDry: () => true,
  ...parts,
});
const back = ({ x, z }: { x: number; z: number }) => Math.hypot(x - FROM.x, z - FROM.z);
/** A wall round a box. */
const box = (x0: number, z0: number, x1: number, z1: number) =>
  [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ] as [number, number][];

describe("the place of the landing", () => {
  it("is 100 m straight back in the open, looking the same way, with spares apart", () => {
    const places = landingPlaces(world(), FROM, CAR);
    expect(places).toHaveLength(16);
    expect(places[0]?.x).toBeCloseTo(0, 6);
    expect(places[0]?.z).toBeCloseTo(896, 6);
    expect(places[0]?.heading).toBe(0);
    places.forEach((place, i) => {
      expect(back(place)).toBeGreaterThanOrEqual(BACK.least - 1e-6);
      expect(back(place)).toBeLessThanOrEqual(BACK.most + 1e-6);
      for (const other of places.slice(0, i))
        expect(Math.hypot(place.x - other.x, place.z - other.z)).toBeGreaterThanOrEqual(4);
    });
  });

  it("is on a street first, also when that is farther aside", () => {
    const onStreet = (x: number) => x > 20 && x < 26;
    const [first, ...others] = landingPlaces(world({ onStreet }), FROM, CAR);
    expect(first?.x).toBeGreaterThan(20);
    expect(first?.x).toBeLessThan(26);
    // The street has less than 16 places, so open ones follow.
    expect(others.some(({ x }) => x <= 20)).toBe(true);
  });

  it("is never in a house, against a wall or on a bank", () => {
    const grid = createCarCollisionGrid([box(-10, 880, 10, 912)]);
    for (const { x, z } of landingPlaces(world({ grid }), FROM, CAR))
      expect(Math.abs(x) > 11 || z < 879 || z > 913).toBe(true);
    const inHouse = (x: number) => x < 5;
    for (const { x } of landingPlaces(world({ inHouse }), FROM, CAR))
      expect(x).toBeGreaterThanOrEqual(5);
    // Steep on the left, level on the right.
    const groundAt = (x: number) => 500 + Math.min(0, x) * 0.5;
    for (const { x } of landingPlaces(world({ groundAt }), FROM, CAR))
      expect(x).toBeGreaterThan(-1);
  });

  it("is never in a pond, not even with one end", () => {
    const isDry = (x: number, z: number, radius: number) => Math.hypot(x, z - 896) >= 6 + radius;
    const places = landingPlaces(world({ isDry }), FROM, CAR);
    expect(places).toHaveLength(16);
    for (const { x, z } of places) expect(Math.hypot(x, z - 896)).toBeGreaterThanOrEqual(8);
  });

  it("turns where there is no room to stand as before", () => {
    // Two long walls from left to right, 4 m apart: only across is there room.
    const grid = createCarCollisionGrid([box(-300, 0, 300, 894), box(-300, 898, 300, 990)]);
    const [first] = landingPlaces(world({ grid }), FROM, { long: 4, wide: 1 });
    expect(first?.z).toBeCloseTo(896, 1);
    expect(Math.abs(Math.sin(first?.heading ?? 0))).toBeCloseTo(1, 9);
  });

  it("needs a way out where there is no street", () => {
    // A yard of 8 m by 8 m, and all the rest is built over.
    const yard = [
      box(-300, 0, 300, 892),
      box(-300, 900, 300, 990),
      box(-300, 892, -4, 900),
      box(4, 892, 300, 900),
    ];
    const grid = createCarCollisionGrid(yard);
    expect(landingPlaces(world({ grid }), FROM, CAR)).toEqual([]);
    expect(landingPlaces(world({ grid, onStreet: () => true }), FROM, CAR)).not.toEqual([]);
  });

  it("goes farther in when all is full near there, up to 500 m, and then says so", () => {
    const upTo = (z: number) => createCarCollisionGrid([box(-400, z, 400, 990)]);
    const [first, ...others] = landingPlaces(world({ grid: upTo(700) }), FROM, CAR);
    expect(back(first ?? FROM)).toBeGreaterThan(290);
    expect(back(first ?? FROM)).toBeLessThan(310);
    expect(others.length).toBeLessThan(2);
    const onStreet = (_: number, z: number) => z < 650;
    const [open, street] = landingPlaces(world({ grid: upTo(700), onStreet }), FROM, CAR);
    expect(back(open ?? FROM)).toBeLessThan(back(street ?? FROM));
    expect(landingPlaces(world({ grid: upTo(400) }), FROM, CAR)).toEqual([]);
  });

  it("stays 20 m inside the line, also where the map is narrow", () => {
    const border = createBorder([[0, 951, 50]]);
    expect(landingPlaces(world({ border }), FROM, CAR)).toEqual([]);
  });
});

describe("who is there", () => {
  const pose = { x: 0, z: 0, heading: 0 };
  const other = { heading: Math.PI / 2, halfLength: 2, halfWidth: 1 };

  it("counts what stands there and what drives there until then", () => {
    const at = (x: number, speed: number) => [{ ...other, x, z: 0, speed }];
    expect(clearIn(pose, CAR, [], 4)).toBe(true);
    expect(clearIn(pose, CAR, at(0, 0), 4)).toBe(false);
    expect(clearIn(pose, CAR, at(-40, 0), 4)).toBe(true);
    // 40 m away at 10 m/s: there in 4 s, not in 2 s, and never when it drives away.
    expect(clearIn(pose, CAR, at(-40, 10), 4)).toBe(false);
    expect(clearIn(pose, CAR, at(-40, 10), 2)).toBe(true);
    expect(clearIn(pose, CAR, at(40, 10), 4)).toBe(true);
    expect(clearIn(pose, CAR, [{ ...other, x: 0, z: 90, speed: 10 }], 4)).toBe(true);
  });
});
