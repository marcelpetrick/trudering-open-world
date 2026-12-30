// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-094 on the shipped map: at each place of a session a pass at the limit gives nothing and a
// faster one gives a ticket, and the officer finds the way back to the post.
import { describe, expect, it } from "vitest";
import { isStandable } from "../../../../src/game/mode";
import { lanePose, type Lane } from "../../../../src/npc/graph";
import { arrestRoom } from "../../../../src/police/arrestPlace";
import { createChecks, type CheckNews, type Driven } from "../../../../src/police/checks/checks";
import { apart } from "../../../../src/police/footpath";
import { HALF_LENGTH, HALF_WIDTH, type Solid } from "../../../../src/police/space";
import { createRng } from "../../../../src/rng";
import { newsOfOne, viewOfOne, type LoneView } from "../alone";
import { loadRealWorld } from "../realWorld";

/** Other work may keep the machine busy. */
const SLOW = 60_000;
const { graph, grid, street, contains, carSpawn, collider } = loadRealWorld();
const start = { x: carSpawn[0] as number, z: carSpawn[2] as number };

function session(seed: number) {
  let vehicles: readonly Solid[] = [];
  const room = arrestRoom(
    (x, z, radius) => contains(x, z) && isStandable(collider, x, z, radius),
    () => vehicles,
  );
  const world = {
    ...{ graph, contains, grid: () => grid, busStops: street.busStops },
    ...{ parked: street.parkedCars.map(([x, z]) => ({ x, z })), free: room.free },
    heightAt: () => 0,
  };
  const checks = createChecks(world, createRng(seed), start);
  const step = (now: Partial<LoneView>) => {
    vehicles = now.vehicles?.() ?? [];
    room.refresh();
    const view: LoneView = {
      ...{ driven: undefined, vehicles: () => [], people: () => [] },
      ...{ phase: "idle", hasPlace: true, eye: { x: 1e5, z: 1e5 }, canSee: () => false, ...now },
    };
    return newsOfOne(checks.step(viewOfOne(view)));
  };
  while (!checks.ready) step({});
  return { checks, step };
}

describe("each place of a session on the map (REQ-094)", () => {
  it(
    "opens, lets a car at the limit pass, and gives a faster one a ticket",
    () => {
      for (const seed of [1, 2, 3]) {
        const { checks, step } = session(seed);
        expect(checks.sites.length).toBeGreaterThanOrEqual(6);
        checks.sites.forEach((site, index) => {
          const road = graph.lanes[site.lane] as Lane;
          const eye = { x: site.x, z: site.z + 100 };
          step({});
          step({ eye });
          expect(checks.live, `session ${seed}, place ${index}`).toMatchObject({ index });
          const pass = (kmh: number) => {
            const speed = kmh / 3.6;
            const news: Omit<CheckNews, "who">[] = [];
            for (let s = site.s - 38; s < site.s + 28; s += speed / 60) {
              const from = lanePose(road, s);
              const driven: Driven = {
                ...{ ...lanePose(road, s + speed / 60), speed, from: { ...from, speed } },
                ...{ halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH },
              };
              const heard = step({ eye, driven });
              if (heard) news.push(heard);
            }
            return news;
          };
          expect(pass(site.limit)).toEqual([]);
          const { limit } = site;
          const ticket = { kmh: limit + 1, limit, site: index };
          expect(pass(limit + 1)).toEqual([{ ticket, felled: false }]);
          // Nobody had to step aside for a car on the lane, and the camera stands.
          expect(checks.draw(1)?.officer).toMatchObject(site.officer);
          expect(checks.live?.state).toBe("open");
        });
      }
    },
    SLOW,
  );

  it(
    "has a way back to the post for an officer who had to step aside",
    () => {
      const { checks, step } = session(1);
      for (const site of checks.sites) {
        const eye = { x: site.x, z: site.z + 100 };
        step({});
        step({ eye });
        const spot = () => checks.draw(1)?.officer ?? { x: NaN, z: NaN };
        // Something stands on the post for a moment.
        const body = { ...site.officer, heading: site.heading, speed: 0 };
        step({ eye, vehicles: () => [{ ...body, halfLength: 0.4, halfWidth: 0.4 }] });
        expect(apart(spot(), site.officer)).toBeGreaterThan(0.5);
        for (let i = 0; i < 120; i++) step({ eye });
        expect(apart(spot(), site.officer)).toBeLessThanOrEqual(0.15);
      }
    },
    SLOW,
  );
});
