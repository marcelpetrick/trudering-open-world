// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-105: the ground of the garage on the shipped map: level, free of everything that stands in the
// streets, beside no path, and with a way for the tank to the next street.
import { describe, expect, it } from "vitest";
import { tank } from "../../../../src/car/spec";
import { boxContact, type Box } from "../../../../src/cars/collision";
import {
  FORECOURT,
  GARAGE,
  HOUSE,
  onGarageGround,
  placeAt,
  TANK_OUT,
} from "../../../../src/city/garage/site";
import { bikeGrounds } from "../../../../src/modes/bikeGrounds";
import { allAtOnce } from "../../../../src/guard/steps";
import { readDoors } from "../../../../src/inside/doors";
import type { Place } from "../../../../src/missions/places";
import { BIKE, placeBikes } from "../../../../src/street/bikes";
import { nearWalk, placeRamps, RAMP_WIDTH } from "../../../../src/street/ramps";
import { loadHouses } from "../../inside/houses";
import { loadRealWorld } from "../../realWorld";
import { worldJson } from "../../worldFile";

describe("REQ-105 the ground of the garage on the map", async () => {
  const world = loadRealWorld();
  const doors = readDoors((await loadHouses()).mesh);
  const front = HOUSE.length / 2;
  /** The house and the forecourt, with a margin (m). */
  const ground = (margin: number): Box => ({
    ...placeAt(FORECOURT / 2, 0),
    heading: GARAGE.heading,
    halfLength: (HOUSE.length + FORECOURT) / 2 + margin,
    halfWidth: HOUSE.width / 2 + margin,
  });

  it("is level and no street, and nobody walks past", () => {
    const heights: number[] = [];
    for (let along = -front; along <= front + FORECOURT; along += 0.5)
      for (const across of [-3.1, -1.5, 0, 1.5, 3.1]) {
        const { x, z } = placeAt(along, across);
        expect(world.surfaceAt(x, z)).toBe("other");
        expect(world.area.contains(x, z)).toBe(true);
        heights.push(world.groundAt(x, z));
      }
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.3);
    const paths = nearWalk(world.graph.walk);
    expect(paths(GARAGE.x, GARAGE.z, 7)).toBe(false);
  });

  it("touches no house, tree, post, fence, parked car, ramp, bicycle or front door", () => {
    // Piece by piece over the whole ground, so nothing can hide inside one large box.
    for (let along = -front - 0.5; along <= front + FORECOURT + 0.5; along += 0.5)
      for (let across = -3.6; across <= 3.6; across += 0.6) {
        const { x, z } = placeAt(along, across);
        expect(world.isFree(x, z, GARAGE.heading, 0.6, 0.7), `${along}, ${across}`).toBe(true);
      }
    for (const plant of world.trees) expect(onGarageGround(plant.x, plant.z)).toBe(false);
    const { street, surfaceAt, isFree, trees: plants, start, area, graph } = world;
    const ramps = placeRamps({
      ...world,
      ...{ bounds: area.bounds, contains: area.contains, nearPath: nearWalk(graph.walk) },
    });
    expect(ramps.length).toBeGreaterThan(5);
    for (const ramp of ramps) {
      const box = {
        x: ramp.x + (ramp.length / 2) * Math.sin(ramp.heading),
        z: ramp.z + (ramp.length / 2) * Math.cos(ramp.heading),
        ...{ heading: ramp.heading, halfLength: ramp.length / 2, halfWidth: RAMP_WIDTH / 2 },
      };
      expect(boxContact(ground(5), box)).toBeUndefined();
    }
    const { places } = worldJson("shops.json") as { places: Place[] };
    const bikes = allAtOnce(
      placeBikes({
        ...{ street, plants, start, surfaceAt, isFree, doors, places, grounds: bikeGrounds(ramps) },
        ...{ contains: area.contains, walk: graph.walk },
      }),
    );
    expect(bikes.length).toBeGreaterThan(20);
    for (const bike of bikes) {
      const box = { ...bike, halfLength: BIKE.length / 2, halfWidth: BIKE.width / 2 };
      expect(boxContact(ground(2), box)).toBeUndefined();
    }
    // E at the door of the garage never means the door of a house as well.
    expect(doors.length).toBeGreaterThan(1000);
    const near = doors.filter(({ x: at, z: to }) => Math.hypot(at - GARAGE.x, to - GARAGE.z) < 15);
    expect(near).toEqual([]);
  });

  it("has a way for the tank from its place to the carriageway", () => {
    let road = 0;
    for (let along = TANK_OUT; along < 45 && road === 0; along += 0.5) {
      const { x, z } = placeAt(along, 0);
      expect(world.isFree(x, z, GARAGE.heading, tank.length, tank.width + 0.4), `${along}`).toBe(
        true,
      );
      if (world.surfaceAt(x, z) === "carriageway") road = along;
    }
    expect(road).toBeGreaterThan(front + FORECOURT);
  });
});
