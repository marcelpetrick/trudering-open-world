// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: where people wait at a stop, their way to a door, and the way back to the paths.
import { describe, expect, it } from "vitest";
import { allAtOnce } from "../../../src/guard/steps";
import type { Spot } from "../../../src/police/footpath";
import {
  findPlaces,
  PLACES,
  touchesBus,
  wayToDoor,
  type PlaceWorld,
} from "../../../src/riders/places";
import { doorSpot, type StopSite } from "../../../src/riders/stops";
import { WAIT } from "../../../src/riders/waves";
import { graphOf } from "../npc/fixtures";
import { busAt, site, stopsOf, street } from "./street";

/** A path 6 m to the right of the lane, from z = 60 to 140. */
/** Other work may keep the machine busy. */
const SLOW = 60_000;

const PATH = { xz: [-60, 600, -60, 1400], e: [0, 1, 0] };
type Block = (x: number, z: number) => boolean;
/** The carriageway is 3 m wide to each side of the lane; `solid` stands in the way. */
const worldOf = (solid: Block = () => false, graph = street(PATH)): PlaceWorld => ({
  graph,
  free: (x, z, half) =>
    ![-half, 0, half].some((dx) => [-half, 0, half].some((dz) => solid(x + dx, z + dz))),
  surfaceAt: (x) => (Math.abs(x) < 3 ? "carriageway" : "sidewalk"),
});
const find = (world: PlaceWorld, sites: readonly StopSite[] = [site(100)], from = { x: 0, z: 0 }) =>
  allAtOnce(findPlaces(world, stopsOf(sites, world.graph), from));
const between = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

describe("the waiting places (REQ-090)", () => {
  it(
    "are as many as the largest group, apart from each other and off the carriageway",
    () => {
      const [stop] = find(worldOf());
      const { waiting } = stop ?? { waiting: [] };
      expect(waiting).toHaveLength(WAIT.most);
      waiting.forEach((spot, i) => {
        expect(spot.x).toBeLessThanOrEqual(-3);
        expect(Math.abs(spot.z - 100)).toBeLessThan(8);
        for (const other of waiting.slice(i + 1))
          expect(between(spot, other)).toBeGreaterThanOrEqual(PLACES.apart);
      });
    },
    SLOW,
  );

  it(
    "are free for a whole person",
    () => {
      // A wall along the stop, and only two gaps of different width in it.
      const gaps = (z: number) => Math.abs(z - 98) < 0.4 || Math.abs(z - 102.9) < 0.3;
      const [stop] = find(worldOf((x, z) => x < -3 && !gaps(z)));
      expect(stop?.waiting.every(({ z }) => Math.abs(z - 98) < 0.1)).toBe(true);
      expect(stop?.waiting.length).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    "keep 1.8 m from the middle of each lane, also where the map has no carriageway",
    () => {
      const bare: PlaceWorld = { ...worldOf(), surfaceAt: () => "sidewalk" };
      const [stop] = find(bare, [site(100, -2)]);
      expect(stop?.waiting.length).toBeGreaterThan(0);
      for (const { x } of stop?.waiting ?? []) expect(x).toBeLessThanOrEqual(-1.8);
    },
    SLOW,
  );

  it(
    "have a way to a door of the bus at the stop",
    () => {
      // A long wall between the kerb and the stop.
      const wall: Block = (x, z) => Math.abs(x + 3.2) < 0.1 && Math.abs(z - 100) < 30;
      expect(find(worldOf(wall))[0]?.waiting).toEqual([]);
      // With an end near the front door they walk round it.
      const short: Block = (x, z) => Math.abs(x + 3.2) < 0.1 && z > 90 && z < 103;
      expect(find(worldOf(short))[0]?.waiting.length).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    "do not exist at a stop without a lane, but its riders find the paths",
    () => {
      const [stop] = find(worldOf(undefined, graphOf([], PATH)));
      expect(stop?.waiting).toEqual([]);
      expect(stop?.out).toBeDefined();
    },
    SLOW,
  );
});

describe("the way back to the paths (REQ-090)", () => {
  it(
    "ends on the nearest path, with its place along it",
    () => {
      const [stop] = find(worldOf());
      const end = stop?.out?.way.at(-1);
      expect(end?.x).toBeCloseTo(-6, 9);
      expect(stop?.out?.edge).toBe(0);
      expect(60 + (stop?.out?.t ?? 0)).toBeCloseTo(end?.z ?? 0, 9);
      expect(Math.abs((end?.z ?? 0) - 100)).toBeLessThan(1);
    },
    SLOW,
  );

  it(
    "does not cross a carriageway, end on a crossing or pass through anything",
    () => {
      const across = graphOf([], { xz: [60, 600, 60, 1400], e: [0, 1, 0] });
      expect(find(worldOf(undefined, across))[0]?.out).toBeUndefined();
      const crossing = street({ ...PATH, e: [0, 1, 1] });
      expect(find(worldOf(undefined, crossing))[0]?.out).toBeUndefined();
      const fenced = worldOf((x) => Math.abs(x + 5.2) < 0.1);
      expect(find(fenced)[0]?.out).toBeUndefined();
    },
    SLOW,
  );

  it(
    "goes round the end of a fence",
    () => {
      const fence: Block = (x, z) => Math.abs(x + 5.2) < 0.1 && z > 93;
      const { way = [] } = find(worldOf(fence))[0]?.out ?? {};
      expect(way.length).toBeGreaterThanOrEqual(2);
      way.slice(1).forEach((spot, i) => {
        const from = way[i] as Spot;
        for (let t = 0; t <= 1; t += 0.01)
          expect(fence(from.x + (spot.x - from.x) * t, from.z + (spot.z - from.z) * t)).toBe(false);
      });
    },
    SLOW,
  );

  it(
    "is at most 40 m long",
    () => {
      const far = (z: number) => street({ xz: [-60, z * 10, -60, z * 10 + 400], e: [0, 1, 0] });
      expect(find(worldOf(undefined, far(130)))[0]?.out).toBeDefined();
      expect(find(worldOf(undefined, far(150)))[0]?.out).toBeUndefined();
    },
    SLOW,
  );

  it(
    "begins where a door of the bus can be reached",
    () => {
      // Only the ground behind the wall has a path; the bus is before it.
      const wall: Block = (x, z) => Math.abs(x + 3.2) < 0.1 && Math.abs(z - 100) < 30;
      expect(find(worldOf(wall))[0]?.out).toBeUndefined();
    },
    SLOW,
  );
});

describe("the search (REQ-090)", () => {
  it(
    "does the stops nearest to the player first and keeps their order in the answer",
    () => {
      const sites = [site(30), site(100), site(170)];
      const world = worldOf();
      const asked: number[] = [];
      const watched: PlaceWorld = {
        ...world,
        surfaceAt: (x, z) => {
          asked.push(z);
          return world.surfaceAt(x, z);
        },
      };
      const found = find(watched, sites, { x: 0, z: 160 });
      expect(asked[0]).toBeGreaterThan(160);
      expect(asked.at(-1)).toBeLessThan(60);
      const [first, second, third] = found.map(({ waiting }) => waiting[0]?.z ?? NaN);
      expect(Math.abs((first as number) - 30)).toBeLessThan(8);
      expect(Math.abs((second as number) - 100)).toBeLessThan(8);
      expect(Math.abs((third as number) - 170)).toBeLessThan(8);
    },
    SLOW,
  );
});

describe("the way to a door (REQ-090)", () => {
  const from = { x: -4, z: 101 };

  it(
    "leads to the front door, or to the middle one when that is blocked",
    () => {
      const bus = busAt(100);
      const front = wayToDoor(worldOf(), bus, from);
      expect(front?.door).toBe(0);
      expect(front?.way).toEqual([from, doorSpot(bus, 0, PLACES.beside)]);
      expect(wayToDoor(worldOf(), bus, from, [false, true])?.door).toBe(1);
      expect(wayToDoor(worldOf(), bus, from, [false, false])).toBeUndefined();
      const post: Block = (x, z) => Math.hypot(x + 1.7, z - 100) < 0.3;
      expect(wayToDoor(worldOf(post), bus, from)?.door).toBe(1);
    },
    SLOW,
  );

  it(
    "never leads through the bus",
    () => {
      const bus = busAt(100);
      // From the other side of the street they walk round it.
      const { way = [] } = wayToDoor(worldOf(), bus, { x: 2.2, z: 99 }) ?? {};
      expect(way.length).toBeGreaterThan(2);
      way.slice(1).forEach((spot, i) => {
        const last = way[i] as Spot;
        for (let t = 0; t <= 1; t += 0.01) {
          const x = last.x + (spot.x - last.x) * t;
          const z = last.z + (spot.z - last.z) * t;
          expect(touchesBus(bus, x, z, 0)).toBe(false);
        }
      });
    },
    SLOW,
  );

  it(
    "knows where the bus is, also when it stands across",
    () => {
      const bus = { x: 0, z: 0, heading: Math.PI / 2 };
      expect(touchesBus(bus, 4.9, 1.2, 0)).toBe(true);
      expect(touchesBus(bus, 5.1, 1.2, 0)).toBe(false);
      expect(touchesBus(bus, 5.1, 1.2, 0.2)).toBe(true);
      expect(touchesBus(bus, 4.9, 1.3, 0)).toBe(false);
    },
    SLOW,
  );
});
