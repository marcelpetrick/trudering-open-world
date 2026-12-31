// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: the rule for the places of the bicycles, on one straight walk along z = 0.
import { describe, expect, it } from "vitest";
import { bicycle } from "../../../src/car/bicycleSpec";
import { allAtOnce } from "../../../src/guard/steps";
import type { Place } from "../../../src/missions/places";
import { BIKE, placeBikes, type BikePlace, type BikeSites } from "../../../src/street/bikes";

const place = (x: number, kind: Place["kind"] = "bakery"): BikeSites["places"][number] => ({
  ...{ kind, x, z: 12, visit: { x, z: 12 } },
});
const door = (x: number, z: number, more: Partial<BikeSites["doors"][number]> = {}) => ({
  // It looks along -z, and the way into the house is +z.
  ...{ x, z, heading: 0, garage: false, width: 1, ...more },
});
const edge = (crossing = false) => ({ a: 0, b: 1, crossing, length: 100 });
const STREET: BikeSites["street"] = {
  ...{ benches: [], busStops: [], fences: [], goals: [], hoops: [], play: [], tables: [] },
};
const SITES: BikeSites = {
  ...{ street: STREET, places: [place(0)], doors: [], plants: [], grounds: [] },
  start: { x: 0, z: 500 },
  walk: { xs: Float64Array.of(-50, 50), zs: Float64Array.of(0, 0), edges: [edge()] },
  ...{ contains: () => true, surfaceAt: () => "other", isFree: () => true },
};
const all = (more: Partial<BikeSites> = {}) => allAtOnce(placeBikes({ ...SITES, ...more }));
/** Those of the first group at the shop. */
const row = (more: Partial<BikeSites> = {}) =>
  all(more)
    .filter(({ at }) => at === "shop")
    .slice(0, 3);
/** A long street with a house every 12 m on one side of it. */
const HOUSES: Partial<BikeSites> = {
  places: [],
  walk: {
    xs: Float64Array.of(-300, 300),
    zs: Float64Array.of(0, 0),
    edges: [{ ...edge(), length: 600 }],
  },
  doors: Array.from({ length: 50 }, (_, i) => door(-294 + 12 * i, 8)),
};

describe("REQ-101 where bicycles stand", () => {
  it("each one takes as much room as the bicycle that the player rides", () => {
    const { length, width, height } = bicycle;
    expect(BIKE).toEqual({ length, width, height });
  });

  it("in a row beside the walk, across it and facing it, each a little askew", () => {
    const bikes = row();
    expect(bikes).toHaveLength(3);
    for (const [index, bike] of bikes.entries()) {
      expect(Math.abs(bike.z)).toBeCloseTo(1.9, 6);
      // A step ahead brings it to the walk.
      expect(Math.abs(bike.z + Math.cos(bike.heading))).toBeLessThan(0.91);
      const next = bikes[index + 1];
      if (next) expect(Math.abs(next.x - bike.x)).toBeCloseTo(0.75, 6);
      expect([bike.lean >= 0, bike.lean < 0.1]).toEqual([true, true]);
    }
    expect(new Set(bikes.map(({ heading }) => heading)).size).toBe(3);
    expect(new Set(bikes.map(({ lean }) => lean)).size).toBe(3);
  });

  it("each kind of place has groups of its own size, but not a workshop", () => {
    const count = (more: Partial<BikeSites>) => {
      const kinds: Partial<Record<BikePlace["at"], number>> = {};
      for (const { at } of all({ places: [], ...more })) kinds[at] = (kinds[at] ?? 0) + 1;
      return kinds;
    };
    const stop = { x: 0, z: 8, heading: 0, shelter: false, bench: false, bin: false };
    expect(count({})).toEqual({ park: 1 });
    expect(count({ places: [place(0, "car_repair")] })).toEqual({ park: 1 });
    expect(count({ places: [place(0)] })).toEqual({ shop: 5 });
    expect(count({ places: [place(0, "school")] })).toEqual({ school: 15 });
    expect(count({ street: { ...STREET, play: [[0, 5, 0, "frame"]] } })).toEqual({ playground: 5 });
    expect(count({ street: { ...STREET, play: undefined, hoops: [[0, 5, 0]] } })).toEqual({
      sport: 8,
    });
    expect(count({ street: { ...STREET, busStops: [stop] } })).toEqual({ stop: 2 });
    expect(count({ street: { ...STREET, benches: [[0, 5]] } })).toEqual({ park: 2 });
  });

  it("a place with others near it gets none of its own", () => {
    const benches = (x: number) =>
      all({
        places: [],
        street: {
          ...STREET,
          benches: [
            [0, 5],
            [x, 5],
          ],
        },
      });
    expect(benches(20)).toHaveLength(2);
  });

  it("a shop that no walk leads to has its bicycles round it", () => {
    const bikes = all({ places: [place(0), { ...place(0), x: 500, visit: { x: 500, z: 0 } }] });
    const there = bikes.filter(({ x }) => x > 400);
    expect(there).toHaveLength(5);
    for (const { x, z } of there) {
      expect(Math.hypot(x - 500, z)).toBeGreaterThanOrEqual(4);
      expect(Math.hypot(x - 500, z)).toBeLessThan(20);
    }
  });

  it("where a whole group has no room, a smaller one stands", () => {
    // Free only from -0.4 to 0.4.
    const bikes = row({ isFree: (x) => Math.abs(x) < 0.4 }).filter(({ x }) => Math.abs(x) < 1);
    expect(bikes).toHaveLength(1);
  });

  it("along houses nobody has a longer way than 66 m, and most stand alone", () => {
    const bikes = all(HOUSES);
    expect(new Set(bikes.map(({ at }) => at))).toEqual(new Set(["house"]));
    for (let x = -296; x <= 296; x += 8)
      expect(Math.min(...bikes.map((bike) => Math.hypot(bike.x - x, bike.z)))).toBeLessThan(67);
    expect(bikes.length).toBeGreaterThanOrEqual(5);
    expect(bikes.length).toBeLessThanOrEqual(9);
    // Some stand at the wall beside a door, some at the edge of the walk.
    const atWall = bikes.filter(({ z }) => Math.abs(z - 7.2) < 0.01);
    expect(atWall.length).toBeGreaterThan(0);
    expect(atWall.length).toBeLessThan(bikes.length);
    for (const { x } of atWall)
      expect(Math.min(...(HOUSES.doors ?? []).map((one) => Math.abs(one.x - x)))).toBeGreaterThan(
        3,
      );
  });

  it("not at the wall behind a fence, nor beside the door of a garage", () => {
    const atWall = (more: Partial<BikeSites>) =>
      all({ ...HOUSES, ...more }).filter(({ z }) => Math.abs(z - 7.2) < 0.01);
    // The way from the walk to the wall is longer than 6 m, and the room of a bicycle is 6.5 m long.
    const fence: BikeSites["isFree"] = (_x, z, _heading, length) =>
      !(z > 3 && z < 5 && length !== 6.5);
    expect(atWall({ isFree: fence })).toEqual([]);
    const garages = HOUSES.doors?.flatMap((one) => [one, { ...one, garage: true, z: 9, width: 0 }]);
    expect(atWall({ doors: garages ?? [] }).length).toBeLessThanOrEqual(atWall({}).length);
  });

  it("gives up where nothing fits, and goes on elsewhere", () => {
    const bikes = all({ ...HOUSES, contains: (x) => x > 0 });
    expect(bikes.length).toBeGreaterThan(1);
    expect(Math.min(...bikes.map(({ x }) => x))).toBeGreaterThan(0);
  });

  it.each<[string, Partial<BikeSites>]>([
    ["the start", { start: { x: 0, z: 30 }, contains: (x) => Math.abs(x) < 20 }],
    ["a crossing", { places: [], walk: { ...SITES.walk, edges: [edge(true)] } }],
    ["the carriageway", { surfaceAt: () => "carriageway" }],
    ["a paved walk", { surfaceAt: () => "sidewalk" }],
    ["the end of the world", { contains: () => false }],
    ["a wall, a fence or a ramp", { isFree: () => false }],
    [
      "the ground of a race",
      { grounds: [0, 20, 40].flatMap((x) => [x, -x].map((at) => ({ x: at, z: 0, radius: 15 }))) },
    ],
  ])("none at %s", (_name, more) => {
    expect(all(more)).toEqual([]);
  });

  /** The row that is nearest to the shop without anything else. */
  const first = row()[0] ?? { x: 0, z: 0 };
  const apart = (bikes: readonly { x: number; z: number }[], { x, z }: { x: number; z: number }) =>
    Math.min(...bikes.map((bike) => Math.hypot(bike.x - x, bike.z - z)));
  const spot = { x: first.x, z: first.z };
  it.each<[string, number, Partial<BikeSites>]>([
    ["a bush", 1.8, { plants: [spot] }],
    [
      "another walk",
      1.8,
      {
        walk: {
          xs: Float64Array.of(-50, 50, first.x, first.x),
          zs: Float64Array.of(0, 0, first.z, 20 * first.z),
          edges: [edge(), { a: 2, b: 3, crossing: true, length: Math.abs(19 * first.z) }],
        },
      },
    ],
    ["the spot of a shop", 4, { places: [place(0), { ...place(0), visit: spot }] }],
    [
      "a bus stop",
      5,
      {
        street: {
          ...STREET,
          busStops: [{ ...spot, heading: 0, shelter: true, bench: true, bin: true }],
        },
      },
    ],
    ["a door", 3, { doors: [door(spot.x, spot.z)] }],
    ["the ground of a race", 9, { grounds: [{ ...spot, radius: 9 }] }],
    [
      "a gate",
      3.5,
      {
        street: {
          ...STREET,
          fences: [
            {
              // The gate is on the second piece; the third point is the second one again.
              p: [
                [-50, first.z],
                [-40, first.z],
                [-40, first.z],
                [40, first.z],
              ],
              h: 1,
              gates: [
                [50 + first.x, 3, 0],
                [900, 3, 0],
              ],
            },
          ],
        },
      },
    ],
  ])("%s keeps them %d m away", (_name, metres, more) => {
    expect(apart(all(), spot)).toBe(0);
    const bikes = all(more);
    expect(bikes.length).toBeGreaterThan(0);
    expect(apart(bikes, spot)).toBeGreaterThanOrEqual(metres);
  });

  it("keeps the drive of a garage free, but not the ground behind and beside it", () => {
    // The door looks along -z over the walk, from 6 m away.
    const garage = door(0, 6, { garage: true, width: 2.4 });
    const bikes = all({ doors: [garage] });
    expect(bikes.length).toBeGreaterThan(0);
    expect(Math.min(...bikes.map(({ x }) => Math.abs(x)))).toBeGreaterThanOrEqual(2.2);
    expect(row({ doors: [{ ...garage, garage: false }] })).toEqual(row());
    expect(row({ doors: [{ ...garage, heading: Math.PI }] })).toEqual(row());
  });
});
