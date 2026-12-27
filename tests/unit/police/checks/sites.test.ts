// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-094: the rules for a place of a speed check, one by one on a straight test street.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid, type CollisionRing } from "../../../../src/car/collision";
import { allAtOnce } from "../../../../src/guard/steps";
import type { RoadGraph } from "../../../../src/npc/graph";
import { apart, type Spot } from "../../../../src/police/footpath";
import {
  CHECKS,
  chooseSites,
  siteAt,
  siteIsFree,
  type CheckSite,
  type SiteWorld,
} from "../../../../src/police/checks/sites";
import { createRng } from "../../../../src/rng";
import { createSpeedTrapWatch } from "../../../../src/street/speedTrap";
import { graphOf, lane, town } from "../../npc/fixtures";
import { car, wall } from "../street";

type Points = readonly (readonly [number, number])[];
/** Other work may keep the machine busy. */
const SLOW = 60_000;

const along: Points = [
  [0, 0],
  [0, 200],
];
interface Street {
  readonly points?: Points;
  readonly kmh?: number;
  readonly end?: { to: number } | { j: number };
  readonly others?: readonly Points[];
  readonly walk?: { xz: number[]; e: number[] };
}
/** One lane to +z, so its right side is -x; `others` are more lanes. */
const graphWith = ({ points = along, kmh = 50, end = { to: 0 }, others = [], walk }: Street) =>
  graphOf(
    [lane(points, kmh, [], end), ...others.map((more) => lane(more, 30, [], { to: 1 }))],
    walk,
  );
const worldOf = (graph: RoadGraph, changes: Partial<SiteWorld> = {}): SiteWorld => {
  const grid = createCarCollisionGrid([]);
  return { graph, grid: () => grid, contains: () => true, busStops: [], parked: [], ...changes };
};
const walled = (...rings: CollisionRing[]): SiteWorld => {
  const grid = createCarCollisionGrid(rings);
  return worldOf(graphWith({}), { grid: () => grid });
};
const at = (s: number, street: Street = {}) => siteAt(worldOf(graphWith(street)), 0, s);
/** The same place with something small at (x, z). */
const with1 = (x: number, z: number) =>
  siteAt(walled(wall(x - 0.1, x + 0.1, z - 0.1, z + 0.1)), 0, 100);
const choose = (world: SiteWorld, seed: number, start: Spot) =>
  allAtOnce(chooseSites(world, createRng(seed), start));

describe("a place of a speed check (REQ-094)", () => {
  it(
    "has the camera, the officer and the patrol car on the right of the lane",
    () => {
      const site = at(100) as CheckSite;
      expect(site).toMatchObject({ lane: 0, s: 100, x: 0, z: 100, heading: 0, limit: 50 });
      expect(site.camera.x).toBeCloseTo(-2.6, 9);
      expect(site.camera.z).toBeCloseTo(100, 9);
      expect(site.officer.x).toBeCloseTo(-3.1, 9);
      expect(site.officer.z).toBeCloseTo(101.4, 9);
      // The car is 14 m before the gate, so a speeding player has passed it when it drives off.
      expect(site.car).toEqual({ ref: 0, at: 86, x: 0, z: 86 });
      expect(CHECKS.car.right).toBe(2.8);
    },
    SLOW,
  );

  it(
    "has a camera that looks at the traffic that comes",
    () => {
      const { facing, heading } = at(100) as CheckSite;
      expect(Math.cos(facing - heading)).toBeCloseTo(-1, 9);
    },
    SLOW,
  );

  it(
    "has a gate across a slanted lane for the watch of the speed cameras",
    () => {
      // 3 m to +x for every 4 m to +z: 100 m along the lane is (60, 80).
      const slanted: Points = [
        [0, 0],
        [120, 160],
      ];
      const site = at(100, { points: slanted }) as CheckSite;
      expect([site.x, site.z]).toEqual([60, 80]);
      // The right side of this lane is to -x and +z.
      expect(site.camera.x).toBeCloseTo(60 - 2.6 * 0.8, 9);
      expect(site.camera.z).toBeCloseTo(80 + 2.6 * 0.6, 9);
      // The angle of a gate runs from +x to +z, that of a lane from +z to +x.
      const { x, z, heading, limit, camera } = site;
      const gate = {
        ...{ x, z, limit, reach: 2, heading: Math.PI / 2 - heading },
        camera: [camera.x, camera.z] as const,
      };
      // 1.8 m to the side of the middle, so a gate at a wrong angle is not crossed there.
      const pass = (kmh: number) =>
        createSpeedTrapWatch([gate]).observe(
          { x: 60 - 1.44 - 0.06, z: 80 + 1.08 - 0.08 },
          { x: 60 - 1.44 + 0.06, z: 80 + 1.08 + 0.08 },
          kmh / 3.6,
        );
      expect(pass(60)).toMatchObject({ kmh: 60, limit: 50 });
      expect(pass(40)).toBeNull();
    },
    SLOW,
  );

  it(
    "lies in a street with a limit of 30 or 50",
    () => {
      expect(at(100, { kmh: 30 })?.limit).toBe(30);
      for (const kmh of [20, 40, 60]) expect(at(100, { kmh }), String(kmh)).toBeUndefined();
    },
    SLOW,
  );

  it(
    "is on a lane of 70 m or more, not on a turn in a junction",
    () => {
      const to = (z: number): Points => [
        [0, 0],
        [0, z],
      ];
      expect(at(40, { points: to(70) })).toBeDefined();
      expect(at(40, { points: to(69.9) })).toBeUndefined();
      expect(at(100, { end: { j: 0 } })).toBeUndefined();
    },
    SLOW,
  );

  it(
    "is seen early: 40 m after the start of the lane and 30 m before its end",
    () => {
      expect(at(40)).toBeDefined();
      expect(at(39.9)).toBeUndefined();
      expect(at(170)).toBeDefined();
      expect(at(170.1)).toBeUndefined();
    },
    SLOW,
  );

  it(
    "is straight from 30 m before to 34 m behind the gate",
    () => {
      const bent = (z: number, turn: number): Points => [
        [0, 0],
        [0, z],
        [100 * Math.sin(turn), z + 100 * Math.cos(turn)],
      ];
      expect(at(100, { points: bent(120, 0.11) })).toBeDefined();
      expect(at(100, { points: bent(120, 0.13) })).toBeUndefined();
      expect(at(100, { points: bent(136, 0.5) })).toBeDefined();
      expect(at(100, { points: bent(133, 0.5) })).toBeUndefined();
      expect(at(100, { points: bent(68, 0.5) })).toBeDefined();
      expect(at(100, { points: bent(71, 0.5) })).toBeUndefined();
    },
    SLOW,
  );

  it(
    "has free ground under the camera, the officer, the car and its way out",
    () => {
      expect(with1(-2.6, 100)).toBeUndefined();
      expect(with1(-3.1, 101.4)).toBeUndefined();
      expect(with1(-2.8, 84.5)).toBeUndefined();
      // Half way out the car is half way between the kerb and the lane.
      expect(with1(-0.6, 92)).toBeUndefined();
      expect(with1(0.9, 98)).toBeUndefined();
      // Behind the car, and beside it on the lane.
      expect(with1(-2.8, 82)).toBeDefined();
      expect(with1(1.5, 86)).toBeDefined();
    },
    SLOW,
  );

  it(
    "is tested again before it opens: something may stand there by then",
    () => {
      const site = at(100) as CheckSite;
      expect(siteIsFree(worldOf(graphWith({})), site)).toBe(true);
      expect(siteIsFree(walled(wall(-3, -2, 88.5, 89.5)), site)).toBe(false);
      // A wreck is a body that the grid does not know.
      const world = worldOf(graphWith({}));
      expect(siteIsFree(world, site, [car(-2.8, 86)])).toBe(false);
      expect(siteIsFree(world, site, [car(-2.6, 101.5)])).toBe(false);
      expect(siteIsFree(world, site, [car(4, 100)])).toBe(true);
    },
    SLOW,
  );

  it(
    "keeps away from bus stops, parked cars and crossings",
    () => {
      const world = (changes: Partial<SiteWorld>) =>
        siteAt(worldOf(graphWith({}), changes), 0, 100);
      expect(world({ busStops: [{ x: 0, z: 130.1 }] })).toBeDefined();
      expect(world({ busStops: [{ x: 0, z: 129.9 }] })).toBeUndefined();
      // The car stands at x = -2.8, z = 86.
      expect(world({ parked: [{ x: -2.8, z: 79.9 }] })).toBeDefined();
      expect(world({ parked: [{ x: -2.8, z: 80.1 }] })).toBeUndefined();
      const crossing = (z: number) => ({ xz: [-50, z * 10, 50, z * 10], e: [0, 1, 1] });
      expect(at(100, { walk: crossing(115.1) })).toBeDefined();
      expect(at(100, { walk: crossing(114.9) })).toBeUndefined();
    },
    SLOW,
  );

  it(
    "leaves the footpath free: 0.5 m to the camera and 0.4 m to the officer",
    () => {
      const path = (x: number) => ({ xz: [x * 10, 0, x * 10, 2000], e: [0, 1, 0] });
      // The camera is at x = -2.6 and the officer at -3.1.
      expect(at(100, { walk: path(-2) })).toBeDefined();
      expect(at(100, { walk: path(-2.2) })).toBeUndefined();
      expect(at(100, { walk: path(-3.6) })).toBeDefined();
      expect(at(100, { walk: path(-3.4) })).toBeUndefined();
      // A path whose ends are one point: its distance counts all the same.
      const dot = (x: number) => ({ xz: [x * 10, 1000, x * 10, 1000], e: [0, 1, 0] });
      expect(at(100, { walk: dot(-2) })).toBeDefined();
      expect(at(100, { walk: dot(-2.2) })).toBeUndefined();
    },
    SLOW,
  );

  it(
    "is 14 m or more from a lane that crosses; the other direction may be near",
    () => {
      const across = (z: number): Points => [
        [-100, z],
        [100, z],
      ];
      expect(at(100, { others: [across(114.1)] })).toBeDefined();
      expect(at(100, { others: [across(113.9)] })).toBeUndefined();
      const back = (x: number): Points => [
        [x, 200],
        [x, 0],
      ];
      expect(at(100, { others: [back(3)] })).toBeDefined();
      // The patrol car would stand on the lane beside it.
      expect(at(100, { others: [back(-4.9)] })).toBeUndefined();
      expect(at(100, { others: [back(-5.1)] })).toBeDefined();
    },
    SLOW,
  );

  it(
    "keeps the same distance from the lanes inside a junction",
    () => {
      const turn = (points: Points) => {
        const lanes = [lane(along, 50, [], { to: 0 }), lane(points, 30, [], { j: 0 })];
        return siteAt(worldOf(graphOf(lanes)), 0, 100);
      };
      const across = (z: number) =>
        turn([
          [-5, z],
          [5, z],
        ]);
      expect(across(114.1)).toBeDefined();
      expect(across(113.9)).toBeUndefined();
      const beside = (x: number) =>
        turn([
          [x, 90],
          [x, 82],
        ]);
      expect(beside(-5.1)).toBeDefined();
      expect(beside(-4.9)).toBeUndefined();
    },
    SLOW,
  );

  it(
    "lies in the playable area, with its car",
    () => {
      const inside = (least: number) =>
        siteAt(worldOf(graphWith({}), { contains: (_x, z) => z > least }), 0, 100);
      expect(inside(85)).toBeDefined();
      expect(inside(87)).toBeUndefined();
      expect(inside(101)).toBeUndefined();
    },
    SLOW,
  );
});

describe("the places of a session (REQ-094)", () => {
  // Streets every 100 m, 1.2 km long. Their crossings are no junctions here, so 40 m stay free.
  const world = worldOf(town());
  const start = { x: 0, z: 0 };

  it(
    "begin 120 to 450 m from the start and keep 500 m from each other",
    () => {
      for (let seed = 1; seed <= 10; seed++) {
        const sites = choose(world, seed, start);
        expect(sites.length).toBeGreaterThan(1);
        expect(sites.length).toBeLessThanOrEqual(CHECKS.most);
        const first = apart(sites[0] as CheckSite, start);
        expect(first).toBeGreaterThanOrEqual(120);
        expect(first).toBeLessThanOrEqual(450);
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
    "are the same for the same random numbers, and differ from session to session",
    () => {
      const places = (seed: number) =>
        choose(world, seed, start).map(({ lane: ref, s }) => [ref, s]);
      expect(places(5)).toEqual(places(5));
      const firsts = Array.from({ length: 10 }, (_, seed) => String(places(seed)[0]));
      expect(new Set(firsts).size).toBeGreaterThan(5);
    },
    SLOW,
  );

  it(
    "are twelve at most",
    () => {
      const many = graphOf(
        Array.from({ length: 30 }, (_, i) =>
          lane(
            [
              [i * 600, 0],
              [i * 600, 100],
            ],
            30,
            [],
            { to: 0 },
          ),
        ),
      );
      expect(choose(worldOf(many), 1, { x: 0, z: -200 })).toHaveLength(12);
    },
    SLOW,
  );

  it(
    "are fewer, or none, where nothing fits, after 600 draws",
    () => {
      // Each draw on this street asks once whether its gate is in the area.
      let draws = 0;
      const contains = () => {
        draws += 1;
        return false;
      };
      expect(choose(worldOf(graphWith({}), { contains }), 1, start)).toEqual([]);
      expect(draws).toBe(600);
      expect(choose(worldOf(graphWith({ kmh: 100 })), 1, start)).toEqual([]);
      // Only the street near the start is there: its place is the only one.
      expect(choose(worldOf(graphWith({})), 1, { x: 0, z: -150 })).toHaveLength(1);
      // Far from the start there is no first place, but the others are there.
      expect(choose(worldOf(graphWith({})), 1, { x: 0, z: -2000 })).toHaveLength(1);
    },
    SLOW,
  );
});
