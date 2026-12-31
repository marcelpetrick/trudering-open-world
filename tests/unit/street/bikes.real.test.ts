// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: the bicycles to borrow on the shipped map: how many, how far somebody on foot is from one,
// in which groups, and in nobody's way.
import { describe, expect, it } from "vitest";
import { boards } from "../../../src/game/borrowRules";
import { bikeGrounds, onLand } from "../../../src/modes/bikeGrounds";
import { isDry, isOffTracks } from "../../../src/game/keepOff";
import { allAtOnce } from "../../../src/guard/steps";
import { readDoors } from "../../../src/inside/doors";
import type { Place } from "../../../src/missions/places";
import { boxContact, type Box } from "../../../src/cars/collision";
import { CITY_COURSE } from "../../../src/modes/cityRace/course";
import { TRACKS } from "../../../src/race/tracks";
import { createCells, type Cells } from "../../../src/street/cells";
import { nearWalk, placeRamps, RAMP_WIDTH } from "../../../src/street/ramps";
import { BIKE, placeBikes, type BikePlace, type BikeSpotKind } from "../../../src/street/bikes";
import { loadHouses } from "../inside/houses";
import { WAYS } from "../race/ways";
import { loadRealWorld } from "../realWorld";
import { worldJson } from "../worldFile";
import { wayOf, waysToBikes } from "./walkWays";

type Spot = Pick<BikePlace, "x" | "z">;
const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

describe("REQ-101 the bicycles on the map", async () => {
  const world = loadRealWorld();
  const doors = readDoors((await loadHouses()).mesh);
  const { places } = worldJson("shops.json") as { places: Place[] };
  const { street, trees: plants, start, surfaceAt, isFree, area } = world;
  const { contains, bounds } = area;
  const { walk } = world.graph;
  const ramps = placeRamps({ ...world, bounds, contains, nearPath: nearWalk(walk) });
  const sites = {
    ...{ street, plants, start, surfaceAt, isFree, doors, places, walk },
    contains: onLand(contains),
    grounds: bikeGrounds(ramps),
  };
  const bikes = allAtOnce(placeBikes(sites));
  const of = (...kinds: BikeSpotKind[]) => bikes.filter(({ at }) => kinds.includes(at));
  const nearest = (spot: Spot, among: readonly Spot[] = bikes) =>
    Math.min(...among.map((bike) => gap(spot, bike)));

  it("are ten times as many as the 41 before, and at all kinds of places", () => {
    expect(bikes.length).toBeGreaterThanOrEqual(410);
    expect(new Set(bikes.map(({ at }) => at))).toEqual(
      new Set([
        ...["station", "school", "church", "playground", "sport", "shop", "stop", "house", "park"],
      ]),
    );
  });

  it("are near for everybody who walks along houses: half within 30 m, 95 % within 60 m", () => {
    const front = doors.filter(({ garage }) => !garage);
    const asked = waysToBikes(walk, front, bikes);
    // The start has none within 40 m, and no way at all leads to a few cut walks at the edge.
    const ways = [0.5, 0.95, 0.99].map((share) => Math.round(wayOf(asked, share)));
    console.log(`REQ-101: ${bikes.length} bicycles; 50, 95, 99 % of the way: ${ways.join(", ")} m`);
    expect(asked.length).toBeGreaterThan(30_000);
    expect(ways[0]).toBeLessThanOrEqual(30);
    expect(ways[1]).toBeLessThanOrEqual(60);
    expect(ways[2]).toBeLessThanOrEqual(100);
  });

  it("stand off the carriageway, clear of all that is solid, and not on a walk", () => {
    const near = nearWalk(walk);
    const alone: BikePlace[] = [];
    for (const bike of bikes) {
      const { x, z, heading } = bike;
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      for (const along of [-0.75, 0, 0.75])
        expect(surfaceAt(x + along * sin, z + along * cos)).not.toBe("carriageway");
      expect(surfaceAt(x, z)).toBe("other");
      expect(isFree(x, z, heading, BIKE.length, BIKE.width)).toBe(true);
      expect(contains(x, z)).toBe(true);
      // Half its width: no wheel stands in a pond or on the tracks.
      expect([isDry(x, z, 0.28), isOffTracks(x, z, 0.28)]).toEqual([true, true]);
      expect(near(x, z, 1.8)).toBe(false);
      if (!near(x, z, 16)) alone.push(bike);
    }
    // No walk leads to a few shops and stops, so theirs stand round the place.
    const round = [...street.busStops, ...places.map(({ visit }) => visit)];
    expect(alone.length).toBeLessThan(40);
    for (const bike of alone) {
      expect(nearest(bike, round)).toBeLessThan(40);
    }
  });

  it("keep away from doors, bushes, stops, the shops' own spots and the start", () => {
    const [doorsAt, plantsAt] = [doors, plants].map((list: readonly Spot[]) => {
      const cells = createCells<Spot>(16);
      for (const spot of list) cells.add(spot, spot);
      return cells;
    }) as [Cells<Spot>, Cells<Spot>];
    for (const bike of bikes) {
      expect(doorsAt.near(bike, 2.99)).toEqual([]);
      expect(plantsAt.near(bike, 1.79)).toEqual([]);
      expect(places.filter(({ visit }) => gap(visit, bike) < 4)).toEqual([]);
      expect(street.busStops.filter((stop) => gap(stop, bike) < 5)).toEqual([]);
      expect(gap(bike, start)).toBeGreaterThanOrEqual(40);
    }
  });

  it("are at each stop, school, church and shop, and many at the station", () => {
    const forgotten = (list: readonly Spot[], reach: number) =>
      list.filter((spot) => nearest(spot) > reach).length;
    expect(forgotten(street.busStops, 45)).toBe(0);
    expect(
      forgotten(
        places.filter(({ kind }) => kind !== "car_repair").map(({ visit }) => visit),
        55,
      ),
    ).toBe(0);
    // Some play equipment stands in a yard that no walk leads to.
    const near = nearWalk(walk);
    const play = (street.play ?? [])
      .map(([x, z]) => ({ x, z }))
      .filter(({ x, z }) => near(x, z, 35));
    expect(play.length).toBeGreaterThanOrEqual(8);
    expect(forgotten(play, 55)).toBe(0);
    expect(of("station").length).toBeGreaterThanOrEqual(25);
  });

  it("stand alone or in groups of 2 to 8, and touch each other nowhere", () => {
    const boxOf = ({ x, z, heading }: BikePlace) => ({
      ...{ x, z, heading, halfLength: BIKE.length / 2, halfWidth: BIKE.width / 2 },
    });
    const sizes = new Set<number>();
    const cells = createCells<BikePlace>(16);
    for (const bike of bikes) cells.add(bike, bike);
    for (const bike of bikes) {
      const others = cells.near(bike, 3).filter((other) => other !== bike);
      expect(others.filter((other) => boxContact(boxOf(bike), boxOf(other)))).toEqual([]);
      // The next one of a row is 0.75 m away.
      let row = new Set([bike]);
      for (const one of row) for (const other of cells.near(one, 0.9)) row = row.add(other);
      sizes.add(row.size);
    }
    expect([...sizes].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("leave the races, the arches and the ramps free", () => {
    const among = (x: number, z: number) => nearest({ x, z });
    for (const { gates, width } of TRACKS)
      for (const { x, z } of gates) expect(among(x, z)).toBeGreaterThan(width / 2 + 3);
    for (const corner of WAYS.field) expect(among(...corner)).toBeGreaterThan(3);
    for (const { x, z, width } of CITY_COURSE.gates)
      expect(among(x, z)).toBeGreaterThanOrEqual(width / 2 + 2.5);
    expect(ramps.length).toBeGreaterThan(5);
    for (const { x, z, heading, length } of ramps)
      for (let along = -40; along <= length + 60; along += 2)
        expect(among(x + along * Math.sin(heading), z + along * Math.cos(heading))).toBeGreaterThan(
          RAMP_WIDTH / 2 + 1,
        );
  });

  it("take nobody who walks along the middle of a walk", () => {
    const cells = createCells<BikePlace & { box: Box }>(16);
    for (const bike of bikes) {
      const { x, z, heading } = bike;
      const box = { x, z, heading, halfLength: BIKE.length / 2, halfWidth: BIKE.width / 2 };
      cells.add({ ...bike, box }, bike);
    }
    const caught: BikePlace[] = [];
    let near = 0;
    for (const { a, b, length } of walk.edges) {
      const [ax, az] = [walk.xs[a] as number, walk.zs[a] as number];
      const way = Math.atan2((walk.xs[b] as number) - ax, (walk.zs[b] as number) - az);
      for (let along = 0; along < length; along += 0.25) {
        const at = { x: ax + along * Math.sin(way), z: az + along * Math.cos(way) };
        const beside = cells.near(at, 3);
        near += beside.length;
        for (const heading of beside.length > 0 ? [way, way + Math.PI] : []) {
          const on = boards({ ...at, heading, speed: 1.4 }, beside, new Set(), true);
          if (on) caught.push(on);
        }
      }
    }
    expect(near).toBeGreaterThan(1000);
    expect(caught).toEqual([]);
  });

  it("are the same each time", () => {
    expect(allAtOnce(placeBikes(sites))).toEqual(bikes);
  });
});
