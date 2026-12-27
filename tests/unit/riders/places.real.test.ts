// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090 on the shipped map: each stop is served from its own lane, and people have room to wait, a
// way to a door and mostly a way back to the paths. The tests check rules and limits, no exact places.
import { describe, expect, it } from "vitest";
import { allAtOnce } from "../../../src/guard/steps";
import { lanePose, nearestOnLane, type Pose } from "../../../src/npc/graph";
import { apart, lengthOf, lineIsOpen, LONGEST_WAY, type Spot } from "../../../src/police/footpath";
import { findPlaces, PLACES, touchesBus, wayToDoor } from "../../../src/riders/places";
import { berthAt, DOORS, zoneAt, type Stop } from "../../../src/riders/stops";
import { createWaves, WAIT } from "../../../src/riders/waves";
import { loadRealStops } from "./realStops";

/** Other work may keep the machine busy. */
const SLOW = 60_000;

const { world, stops, sites, start } = loadRealStops();
const places = allAtOnce(findPlaces(world, stops, start));
const { graph, free, surfaceAt } = world;
/** The stops with a lane, each with the bus at it. */
const served = stops.flatMap((stop, index) =>
  stop.berth ? [{ stop, index, bus: berthAt(stop.berth) }] : [],
);
const waitingAt = (index: number) => places[index]?.waiting ?? [];
/** The stops without a way back to the paths: they have no guests (A-90). */
const shut = places.flatMap(({ out }, index) => (out ? [] : [index]));
/** The same place of the front door, but the bus looks the other way. */
const turned = ({ berth }: Stop): Pose => {
  const { x, z, heading } = berth as Pose;
  const back = heading + Math.PI;
  return { x: x - DOORS[0] * Math.sin(back), z: z - DOORS[0] * Math.cos(back), heading: back };
};

describe("the stops of the map (REQ-090)", () => {
  it(
    "nearly all have a lane on their road side, and a bus there serves just this stop",
    () => {
      expect(stops).toHaveLength(sites.length);
      expect(served.length).toBeGreaterThan(sites.length * 0.9);
      for (const { stop, index, bus } of served) {
        expect(zoneAt(stops, bus), `stop ${index}`).toBe(index);
        expect(zoneAt(stops, turned(stop)), `stop ${index}, turned`).not.toBe(index);
      }
    },
    SLOW,
  );
});

describe("the waiting places of the map (REQ-090)", () => {
  it(
    "hold nobody at a stop without a way back to the paths, and no group comes there",
    () => {
      expect(shut.length).toBeGreaterThan(0);
      let id = 0;
      const sites = stops.map(({ x, z }, index) => ({ x, z, waiting: waitingAt(index) }));
      const waves = createWaves({ seed: 1, stops: sites, newId: () => id++ });
      for (const index of shut) {
        expect(waitingAt(index), `stop ${index}`).toEqual([]);
        const { x, z } = stops[index] as Stop;
        // Five times the pause between two groups, out of view.
        for (let now = 0; now <= WAIT.again * 5; now += WAIT.again) {
          waves.step({ player: { x, z }, now, others: 0, canSee: () => false });
          expect(waves.at(index), `stop ${index}`).toEqual([]);
        }
      }
      expect(id).toBeGreaterThan(0);
    },
    SLOW,
  );

  it(
    "hold the largest group at nine of ten stops with a lane, and nobody at the others",
    () => {
      const full = served.filter(({ index }) => waitingAt(index).length === WAIT.most);
      expect(full.length).toBeGreaterThanOrEqual(served.length * 0.9);
      stops.forEach(({ berth }, index) => {
        expect(waitingAt(index).length).toBeLessThanOrEqual(berth ? WAIT.most : 0);
      });
    },
    SLOW,
  );

  it(
    "are free, apart from each other, and away from the carriageway and the lanes",
    () => {
      for (const { stop, index } of served) {
        const near = graph.lanes.filter((lane) => {
          const { s } = nearestOnLane(lane, stop.x, stop.z);
          return apart(lanePose(lane, s), stop) < 30;
        });
        waitingAt(index).forEach((spot, i, all) => {
          const name = `stop ${index}, place ${i}`;
          expect(surfaceAt(spot.x, spot.z), name).not.toBe("carriageway");
          expect(free(spot.x, spot.z, PLACES.stand), name).toBe(true);
          for (const lane of near) {
            const { s } = nearestOnLane(lane, spot.x, spot.z);
            expect(apart(lanePose(lane, s), spot), name).toBeGreaterThanOrEqual(PLACES.lane);
          }
          for (const other of all.slice(i + 1))
            expect(apart(spot, other), name).toBeGreaterThanOrEqual(PLACES.apart);
        });
      }
    },
    SLOW,
  );

  it(
    "have a free way to a door of the bus at the stop",
    () => {
      for (const { index, bus } of served) {
        for (const spot of waitingAt(index)) {
          const way = wayToDoor(world, bus, spot)?.way ?? [];
          expect(way.length, `stop ${index}`).toBeGreaterThanOrEqual(2);
          expect(lengthOf(way)).toBeLessThanOrEqual(LONGEST_WAY + 0.5);
          // findFootpath does not look between two squares of 0.4 m, so 0.1 m is sure on all of the way.
          const isFree = (x: number, z: number) => free(x, z, 0.1) && !touchesBus(bus, x, z, 0.1);
          way
            .slice(1)
            .forEach((spot2, i) => expect(lineIsOpen(way[i] as Spot, spot2, isFree)).toBe(true));
        }
      }
    },
    SLOW,
  );
});

describe("the search on the map (REQ-073, REQ-090)", () => {
  it(
    "asks at most 3,000 questions about the ground in one step",
    () => {
      let asked = 0;
      const count = <Place extends unknown[], Answer>(answer: (...place: Place) => Answer) => {
        return (...place: Place) => {
          asked += 1;
          return answer(...place);
        };
      };
      const watched = { graph, free: count(free), surfaceAt: count(surfaceAt) };
      const search = findPlaces(watched, stops, start);
      let most = 0;
      let step;
      do {
        asked = 0;
        step = search.next();
        most = Math.max(most, asked);
      } while (!step.done);
      expect(step.value).toEqual(places);
      expect(most).toBeGreaterThan(0);
      expect(most).toBeLessThan(3000);
    },
    SLOW,
  );
});

describe("the ways back to the paths of the map (REQ-090)", () => {
  it(
    "exist at most stops, over no carriageway and through nothing solid",
    () => {
      const ways = places.flatMap(({ out }) => (out ? [out] : []));
      expect(ways.length).toBeGreaterThan(stops.length * 0.8);
      const { xs, zs, edges } = graph.walk;
      for (const { way, edge, t } of ways) {
        expect(lengthOf(way)).toBeLessThanOrEqual(PLACES.out);
        const isFree = (x: number, z: number) =>
          surfaceAt(x, z) !== "carriageway" && free(x, z, 0.2);
        expect(lineIsOpen(way[0] as Spot, way[1] as Spot, isFree)).toBe(true);
        const path = edges[edge];
        if (!path) throw new Error(`no path ${edge}`);
        expect(path.crossing).toBe(false);
        // The end is where a walker on this path would be.
        const share = t / path.length;
        const on = (values: Float64Array) =>
          (values[path.a] as number) * (1 - share) + (values[path.b] as number) * share;
        expect(share).toBeLessThanOrEqual(1);
        expect(apart(way[1] as Spot, { x: on(xs), z: on(zs) })).toBeLessThan(0.01);
      }
    },
    SLOW,
  );
});
