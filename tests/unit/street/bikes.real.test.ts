// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: the bicycles to borrow on the shipped map: how many, in which groups, and in nobody's way.
import { describe, expect, it } from "vitest";
import { allAtOnce } from "../../../src/guard/steps";
import { readDoors } from "../../../src/inside/doors";
import type { Place } from "../../../src/missions/places";
import { nearWalk } from "../../../src/street/ramps";
import { BIKE, placeBikes, type BikePlace } from "../../../src/street/bikes";
import { loadHouses } from "../inside/houses";
import { loadRealWorld } from "../realWorld";
import { worldJson } from "../worldFile";

type Spot = Pick<BikePlace, "x" | "z">;
const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

describe("REQ-101 the bicycles on the map", async () => {
  const world = loadRealWorld();
  const doors = readDoors((await loadHouses()).mesh);
  const { places } = worldJson("shops.json") as { places: Place[] };
  const { street, trees: plants, start, surfaceAt, isFree, area } = world;
  const { contains } = area;
  const { walk } = world.graph;
  const sites = { street, plants, start, surfaceAt, isFree, contains, doors, places, walk };
  const bikes = allAtOnce(placeBikes(sites));

  it("are at least 25, at all kinds of places, in groups of 1 to 4", () => {
    expect(bikes.length).toBeGreaterThanOrEqual(25);
    expect(bikes.length).toBeLessThanOrEqual(45);
    const kinds = ["station", "school", "church", "playground", "shop", "park"];
    expect([...new Set(bikes.map(({ at }) => at))].sort()).toEqual(kinds.sort());
    for (const bike of bikes) {
      const group = bikes.filter((other) => gap(bike, other) < 5);
      expect(group.length).toBeLessThanOrEqual(4);
    }
  });

  it("stand off the carriageway, clear of all that is solid, beside a walk but not on it", () => {
    const near = nearWalk(walk);
    for (const { x, z, heading } of bikes) {
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      for (const along of [-0.75, 0, 0.75])
        expect(surfaceAt(x + along * sin, z + along * cos)).not.toBe("carriageway");
      expect(isFree(x, z, heading, BIKE.length, BIKE.width)).toBe(true);
      expect(contains(x, z)).toBe(true);
      expect([near(x, z, 5), near(x, z, 1.8)]).toEqual([true, false]);
    }
  });

  it("keep away from doors, bushes, the shops' own spots and the start", () => {
    for (const bike of bikes) {
      expect(doors.filter((door) => gap(door, bike) < 3)).toEqual([]);
      expect(plants.filter((plant) => gap(plant, bike) < 1.8)).toEqual([]);
      expect(places.filter(({ visit }) => gap(visit, bike) < 4)).toEqual([]);
      expect(gap(bike, start)).toBeGreaterThan(30);
    }
  });

  it("are the same each time", () => {
    expect(allAtOnce(placeBikes(sites))).toEqual(bikes);
  });
});
