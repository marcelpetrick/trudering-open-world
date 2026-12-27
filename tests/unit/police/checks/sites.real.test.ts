// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-094 on the shipped map: several sessions get different places, and each keeps the rules. The
// tests check rules and limits, no exact places.
import { describe, expect, it } from "vitest";
import { allAtOnce } from "../../../../src/guard/steps";
import { lanePose, nearestOnLane, type Lane } from "../../../../src/npc/graph";
import { apart, type Spot } from "../../../../src/police/footpath";
import {
  CHECKS,
  chooseSites,
  parkedPose,
  siteIsFree,
  type CheckSite,
  type SiteWorld,
} from "../../../../src/police/checks/sites";
import { clearOfWalls } from "../../../../src/police/space";
import { createRng } from "../../../../src/rng";
import { loadRealWorld } from "../realWorld";

/** Other work may keep the machine busy. */
const SLOW = 60_000;

const { graph, grid, street, contains, carSpawn } = loadRealWorld();
const world: SiteWorld = {
  ...{ graph, contains, grid: () => grid, busStops: street.busStops },
  parked: street.parkedCars.map(([x, z]) => ({ x, z })),
};
const start = { x: carSpawn[0] as number, z: carSpawn[2] as number };
const choose = (seed: number) => allAtOnce(chooseSites(world, createRng(seed), start));
const sessions = Array.from({ length: 12 }, (_, seed) => choose(seed + 1));
const every = sessions.flat();

const laneOf = ({ lane }: CheckSite) => graph.lanes[lane] as Lane;
/** How far a place is to the right of the lane, and ahead of the gate along it. */
const seenFrom = (site: CheckSite, { x, z }: Spot) => {
  const { s, offset } = nearestOnLane(laneOf(site), x, z);
  return { right: offset, ahead: s - site.s };
};

describe("the speed checks of a session on the map (REQ-094)", () => {
  it(
    "are at most 12, 500 m apart, and the first is near the start of the car",
    () => {
      for (const sites of sessions) {
        expect(sites.length).toBeGreaterThanOrEqual(6);
        expect(sites.length).toBeLessThanOrEqual(12);
        expect(apart(sites[0] as CheckSite, start)).toBeLessThanOrEqual(450);
        sites.forEach((site, i) => {
          expect(apart(site, start)).toBeGreaterThanOrEqual(120);
          for (const other of sites.slice(i + 1))
            expect(apart(site, other)).toBeGreaterThanOrEqual(500);
        });
      }
    },
    SLOW,
  );

  it(
    "vary from session to session, and the same numbers give the same places",
    () => {
      expect(choose(1)).toEqual(sessions[0]);
      expect(new Set(sessions.map(([first]) => first?.lane)).size).toBeGreaterThan(3);
    },
    SLOW,
  );
});

describe("the search on the map (REQ-073, REQ-094)", () => {
  it(
    "asks about few of the 6,000 lanes in each step, also in the first one",
    () => {
      // The shape of a lane is read once for each question about a place on it.
      let asked = 0;
      const lanes = graph.lanes.map((lane): Lane => ({
        ...lane,
        get xs() {
          asked += 1;
          return lane.xs;
        },
      }));
      const watched = { ...world, graph: { ...graph, lanes } };
      const search = chooseSites(watched, createRng(1), start);
      let most = 0;
      let step;
      do {
        asked = 0;
        step = search.next();
        most = Math.max(most, asked);
      } while (!step.done);
      expect(step.value).toEqual(sessions[0]);
      expect(most).toBeGreaterThan(0);
      expect(most).toBeLessThan(700);
    },
    SLOW,
  );

  it(
    "looks closely at the few footpaths near a place, not at all 12,000",
    () => {
      // A footpath that is too far east or west is never asked for its z.
      let asked = 0;
      const zs = new Proxy(graph.walk.zs, {
        get(target, key) {
          asked += 1;
          return target[Number(key)];
        },
      });
      const watched = { ...world, graph: { ...graph, walk: { ...graph.walk, zs } } };
      const search = chooseSites(watched, createRng(1), start);
      let most = 0;
      let step;
      do {
        asked = 0;
        step = search.next();
        most = Math.max(most, asked);
      } while (!step.done);
      expect(step.value).toEqual(sessions[0]);
      expect(most).toBeGreaterThan(0);
      expect(most).toBeLessThan(2000);
    },
    SLOW,
  );
});

describe("each speed check on the map (REQ-094)", () => {
  it(
    "stands at a street with a limit of 30 or 50, inside the playable area",
    () => {
      for (const { lane, s, limit, x, z } of every) {
        const street30or50 = graph.lanes[lane];
        expect([30, 50]).toContain(limit);
        expect((street30or50?.speed ?? 0) * 3.6).toBeCloseTo(limit, 6);
        expect(street30or50?.junction).toBe(false);
        expect(s).toBeGreaterThanOrEqual(40);
        expect((street30or50?.length ?? 0) - s).toBeGreaterThanOrEqual(30);
        expect(contains(x, z)).toBe(true);
      }
    },
    SLOW,
  );

  it(
    "has the camera and the officer on free ground on the right, the car before them",
    () => {
      const person = { long: 0.35, wide: 0.35 };
      for (const site of every) {
        for (const spot of [site.camera, site.officer]) {
          const { right, ahead } = seenFrom(site, spot);
          expect(right).toBeGreaterThan(2);
          expect(right).toBeLessThan(3.6);
          expect(Math.abs(ahead)).toBeLessThan(2);
          expect(clearOfWalls(grid, { ...spot, heading: site.heading }, 0, person)).toBe(true);
        }
        expect(seenFrom(site, site.car).ahead).toBeLessThan(-13);
        expect(siteIsFree(world, site)).toBe(true);
      }
    },
    SLOW,
  );

  it(
    "has nobody and nothing on any lane",
    () => {
      /** From a place to the middle of the nearest lane. */
      const toLane = (spot: Spot) =>
        Math.min(
          ...graph.lanes.map((lane) => {
            const { s } = nearestOnLane(lane, spot.x, spot.z);
            return apart(lanePose(lane, s), spot);
          }),
        );
      for (const site of every) {
        // A car of the traffic needs 0.9 m to each side of the middle, and the police car too.
        expect(toLane(site.camera)).toBeGreaterThan(1.5);
        expect(toLane(site.officer)).toBeGreaterThan(1.5);
        expect(toLane(parkedPose(graph, site))).toBeGreaterThan(1.8);
      }
    },
    SLOW,
  );

  it(
    "leaves room for the car on the lane at the end of its way out",
    () => {
      for (const { lane, s } of every) {
        const out = lanePose(graph.lanes[lane] as (typeof graph.lanes)[number], s - 2);
        expect(clearOfWalls(grid, out, 0)).toBe(true);
      }
    },
    SLOW,
  );

  it(
    "keeps away from bus stops, parked cars and crossings",
    () => {
      const { xs, zs, edges } = graph.walk;
      const crossings = edges.flatMap(({ a, b, crossing }) =>
        crossing
          ? [
              {
                x: ((xs[a] as number) + (xs[b] as number)) / 2,
                z: ((zs[a] as number) + (zs[b] as number)) / 2,
              },
            ]
          : [],
      );
      expect(crossings.length).toBeGreaterThan(0);
      const least = (from: Spot, all: readonly Spot[]) =>
        Math.min(...all.map((spot) => apart(from, spot)));
      for (const site of every) {
        expect(least(site, street.busStops)).toBeGreaterThanOrEqual(CHECKS.busStop);
        expect(least(site, crossings)).toBeGreaterThanOrEqual(CHECKS.crossing);
        for (const spot of [site.camera, site.officer])
          expect(least(spot, world.parked)).toBeGreaterThan(1);
      }
    },
    SLOW,
  );
});
