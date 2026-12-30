// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: the herds in the shipped woods, with runners, cars and shots right among them.
import { describe, expect, it } from "vitest";
import { circleOutOfBox } from "../../../src/cars/collision";
import type { Danger } from "../../../src/game/dangers";
import { createRng } from "../../../src/rng";
import { createHerd } from "../../../src/wildlife/herd";
import { makeHomes } from "../../../src/wildlife/homes";
import type { Spot } from "../../../src/wildlife/places";
import { loadWoods, ROUTES } from "./realWoods";
import type { Line } from "./woods";

const { places, collider, walls, classAt, fences } = loadWoods();
const STEP = 1 / 60;

/** Whether two lines cross. */
function cross([a, b]: Line, [c, d]: Line): boolean {
  const side = (p: Spot, q: Spot, r: Spot) =>
    Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

describe("REQ-092 the herds in the shipped woods", () => {
  it("never go through a trunk, a fence or a house and never leave the wood", () => {
    const rng = createRng(4);
    const seen = { out: 0, trunk: 0, house: 0, fence: 0, touched: 0 };
    let [metres, most, flights] = [0, 0, 0];
    for (let visit = 0; visit < 12; visit++) {
      const herd = createHerd(
        { places, homes: makeHomes(places, visit, collider), collider, groundAt: () => 0 },
        { seed: visit },
      );
      const way = ROUTES[visit % 2 ? "A" : "B"];
      const player = { ...(way[rng.int(way.length)] as Spot) };
      let last = new Map<object, Spot>();
      let car = { x: 0, z: 0, heading: 0, speed: 0 };
      for (let step = 0; step < 60 * 60; step++) {
        // The player runs from one animal to the next; a car crosses the wood every five seconds.
        const goal = herd.animals[Math.floor(step / 600) % Math.max(1, herd.animals.length)];
        if (goal) {
          const heading = Math.atan2(goal.x - player.x, goal.z - player.z);
          player.x += 4 * STEP * Math.sin(heading);
          player.z += 4 * STEP * Math.cos(heading);
        }
        if (step % 300 === 0) {
          const heading = rng.range(0, 2 * Math.PI);
          const from = herd.animals[rng.int(herd.animals.length)] ?? player;
          const [x, z] = [from.x - 60 * Math.sin(heading), from.z - 60 * Math.cos(heading)];
          car = { x, z, heading, speed: rng.range(8, 40) };
        }
        const [vx, vz] = [car.speed * Math.sin(car.heading), car.speed * Math.cos(car.heading)];
        car.x += vx * STEP;
        car.z += vz * STEP;
        const box = { x: car.x, z: car.z, heading: car.heading, halfLength: 2.1, halfWidth: 0.9 };
        const dangers: Danger[] = [
          { kind: "runner", ...player, vx: 0, vz: 0 },
          { kind: "vehicle", x: car.x, z: car.z, vx, vz, box },
        ];
        if (step % 1500 === 1499) herd.alarm(player);
        herd.step(STEP, [player], dangers, () => false);
        flights += herd.takeFled().length;
        most = Math.max(most, herd.animals.length);
        const now = new Map<object, Spot>();
        for (const animal of herd.animals) {
          const { x, z } = animal;
          now.set(animal, { x, z });
          if (classAt(x, z) !== 2) seen.out++;
          if (collider.clearance(x, z, 0.34) < 0.34) seen.trunk++;
          if (circleOutOfBox(x, z, 0.35, box)) seen.touched++;
          const from = last.get(animal);
          // Each second the way since then: a fence is far thicker in the grid than one step.
          if (!from || step % 60) {
            if (from) now.set(animal, from);
            continue;
          }
          if (walls.insideFootprint(x, z)) seen.house++;
          metres += Math.hypot(x - from.x, z - from.z);
          const near = fences.filter(([a]) => Math.hypot(a.x - x, a.z - z) < 150);
          if (near.some((fence) => cross([from, { x, z }], fence))) seen.fence++;
        }
        last = now;
      }
    }
    expect(seen).toEqual({ out: 0, trunk: 0, house: 0, fence: 0, touched: 0 });
    // The test was a hard one: they ran 18 km.
    expect(metres).toBeGreaterThan(15_000);
    expect(flights).toBeGreaterThan(100);
    expect(most).toBeLessThanOrEqual(26);
    expect(most).toBeGreaterThan(15);
  }, 120_000);
});
