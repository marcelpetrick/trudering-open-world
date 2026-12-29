// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: the rule for the places of the bicycles, on one straight walk along z = 0.
import { describe, expect, it } from "vitest";
import { allAtOnce } from "../../../src/guard/steps";
import type { Place } from "../../../src/missions/places";
import { placeBikes, type BikeSites } from "../../../src/street/bikes";

const place = (x: number, kind: Place["kind"] = "school"): BikeSites["places"][number] => ({
  ...{ kind, x, z: 12, visit: { x, z: 12 } },
});
const edge = (crossing = false) => ({ a: 0, b: 1, crossing, length: 400 });
const SITES: BikeSites = {
  street: { benches: [], fences: [] },
  ...{ places: [place(0)], doors: [], plants: [], start: { x: 0, z: 500 } },
  walk: { xs: Float64Array.of(-200, 200), zs: Float64Array.of(0, 0), edges: [edge()] },
  ...{ contains: () => true, surfaceAt: () => "other", isFree: () => true },
};
const bikes = (more: Partial<BikeSites> = {}) => allAtOnce(placeBikes({ ...SITES, ...more }));

describe("REQ-101 where bicycles stand", () => {
  it("in a row beside the walk, across it and facing it", () => {
    const row = bikes();
    expect(row).toHaveLength(4);
    for (const [index, bike] of row.entries()) {
      expect(Math.abs(bike.z)).toBeCloseTo(1.9, 6);
      // A step ahead brings it to the walk.
      expect(Math.abs(bike.z + Math.cos(bike.heading))).toBeCloseTo(0.9, 6);
      const next = row[index + 1];
      if (next) expect(Math.abs(next.x - bike.x)).toBeCloseTo(0.75, 6);
      expect(bike.at).toBe("school");
    }
  });

  it("each kind has its number of groups, and the groups are 90 m apart", () => {
    const four = [-180, -60, 60, 180].map((x) => place(x));
    expect(bikes({ places: four })).toHaveLength(4 + 3 + 4);
    expect(bikes({ places: [place(0), place(89)] })).toHaveLength(4);
    expect(bikes({ places: [place(0), place(90)] })).toHaveLength(4 + 3);
  });

  it("at shops, play equipment and benches, but not at a workshop", () => {
    const at = (more: Partial<BikeSites>) => bikes({ places: [], ...more }).map((bike) => bike.at);
    expect(at({ places: [place(0, "bakery")] })).toEqual(["shop", "shop"]);
    expect(at({ places: [place(0, "car_repair")] })).toEqual([]);
    const street = { benches: [], fences: [] };
    expect(at({ street: { ...street, play: [[0, 5, 0, "frame"]] } })).toEqual([
      ...["playground", "playground"],
    ]);
    expect(at({ street: { ...street, benches: [[0, 5]] } })).toEqual(["park"]);
  });

  it.each<[string, Partial<BikeSites>]>([
    ["the start", { start: { x: 0, z: 30 } }],
    ["a crossing", { walk: { ...SITES.walk, edges: [edge(true)] } }],
    ["the carriageway", { surfaceAt: () => "carriageway" }],
    ["the end of the world", { contains: () => false }],
    ["a wall, a fence or a ramp", { isFree: () => false }],
  ])("none at %s", (_name, more) => {
    expect(bikes(more)).toEqual([]);
  });

  /** The row that is nearest to the school without anything else. */
  const first = bikes()[0] ?? { x: 0, z: 0 };
  const apart = (row: ReturnType<typeof bikes>, { x, z }: { x: number; z: number }) =>
    Math.min(...row.map((bike) => Math.hypot(bike.x - x, bike.z - z)));
  const spot = { x: first.x, z: first.z };
  it.each<[string, number, Partial<BikeSites>]>([
    ["a bush", 1.8, { plants: [spot] }],
    [
      "another walk",
      1.8,
      {
        walk: {
          xs: Float64Array.of(-200, 200, first.x, first.x),
          zs: Float64Array.of(0, 0, first.z, 40 * first.z),
          edges: [edge(), { a: 2, b: 3, crossing: true, length: Math.abs(39 * first.z) }],
        },
      },
    ],
    ["the spot of a shop", 4, { places: [place(0), { ...place(0), visit: spot }] }],
    ["a door", 3, { doors: [{ ...spot, heading: 0, garage: false, width: 1 }] }],
    [
      "a gate",
      3.5,
      {
        street: {
          benches: [],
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
    expect(apart(bikes(), spot)).toBe(0);
    const row = bikes(more);
    expect(row.length).toBeGreaterThan(0);
    expect(apart(row, spot)).toBeGreaterThanOrEqual(metres);
  });

  it("keeps the drive of a garage free, but not the ground behind and beside it", () => {
    // The door looks along -z over the walk, from 6 m away.
    const garage = { x: 0, z: 6, heading: 0, garage: true, width: 2.4 };
    const row = bikes({ doors: [garage] });
    expect(row).toHaveLength(4);
    expect(Math.min(...row.map(({ x }) => Math.abs(x)))).toBeGreaterThanOrEqual(2.2);
    expect(bikes({ doors: [{ ...garage, garage: false }] })).toEqual(bikes());
    expect(bikes({ doors: [{ ...garage, heading: Math.PI }] })).toEqual(bikes());
  });
});
