// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026, REQ-028: the cars that stand in a jam do not take the places of those that drive, and the ones
// that do not get out of it go where nobody sees them. New ones come from far ahead of a fast player.
import { describe, expect, it } from "vitest";
import type { Box } from "../../../src/cars/collision";
import type { NpcView } from "../../../src/npc";
import type { RoadGraph } from "../../../src/npc/graph";
import { createNpcSimulation, type NpcOptions } from "../../../src/npc/simulation";
import { MOST_CARS, type Ring } from "../../../src/npc/spawn";
import { carPose } from "../../../src/npc/traffic";
import { alone } from "./alone";
import { graphOf, lane, straight } from "./fixtures";

const DT = 1 / 30;
const nobody = { min: 20, max: 100, despawn: 200, target: 0 };
/** Three pieces of a trunk across a street at x = 0: nobody gets past them. */
const trunk = (z: number): Box[] =>
  [-1.8, 0, 1.8].map((x) => ({
    ...{ x, z, heading: Math.PI / 2 },
    ...{ halfLength: 0.9, halfWidth: 0.4 },
  }));

function city(graph: RoadGraph, ring: Ring, options: NpcOptions = {}) {
  return createNpcSimulation(graph, { seed: 3, carRing: ring, pedestrianRing: nobody, ...options });
}
type Npc = ReturnType<typeof city>;

/** Steps that somebody can look at in between: a longer one is a jump. */
function drive(npc: Npc, seconds: number, view: () => NpcView, look?: () => void) {
  for (let step = 0; step < seconds / DT; step++) {
    npc.step(DT, view());
    look?.();
  }
}

describe("cars in a jam (REQ-028)", () => {
  /** One car before the trunk; the player stands so far away from it. */
  function stuck(away: number, canSee: (x: number, z: number) => boolean) {
    const graph = straight(600);
    const npc = city(graph, { min: 20, max: 150, despawn: 400, target: 1 });
    npc.step(DT, alone({ x: 0, z: -100 }));
    const [car] = npc.cars;
    if (!car) throw new Error("no car");
    Object.assign(car, { s: 180, speed: 5, route: [] });
    const player = { x: 0, z: -200 + away };
    const view = () => alone({ ...player, lying: trunk(-200), canSeeCar: canSee });
    drive(npc, 38, view);
    const early = npc.cars.includes(car);
    drive(npc, 12, view);
    return { early, late: npc.cars.includes(car), jammed: car.jammed ?? 0 };
  }

  it("go after 40 s, but only out of view and far from the player", () => {
    expect(stuck(-80, () => false)).toMatchObject({ early: true, late: false });
    // Somebody sees it, or the player is near.
    const seen = stuck(-80, () => true);
    expect(seen).toMatchObject({ early: true, late: true });
    expect(seen.jammed).toBeGreaterThan(40);
    expect(stuck(-40, () => false)).toMatchObject({ early: true, late: true });
  });

  /** How many cars there are at most, and how many of them drive at the end, beside a closed street. */
  function besideJam(target: number) {
    // The street at x = 0 is closed; the one 60 m beside it is free. Each side has one way only.
    const north = (x: number) => [[x, 0] as const, [x, -1200] as const];
    const graph = graphOf([lane(north(0), 50, [], { to: 0 }), lane(north(60), 50, [], { to: 1 })]);
    const npc = city(graph, { min: 20, max: 180, despawn: 1000, target });
    const view = () => alone({ x: 30, z: -500, lying: trunk(-560), canSeeCar: () => true });
    npc.step(DT, view());
    // The first ones are in the street that is closed.
    npc.cars.forEach((car, i) =>
      Object.assign(car, { lane: 0, s: 545 - 9 * i, speed: 0, route: [] }),
    );
    const jam = npc.cars.length;
    // Behind the player's back new ones may appear.
    const hidden = () => alone({ x: 30, z: -500, lying: trunk(-560), canSeeCar: (x) => x < 30 });
    let most = 0;
    drive(npc, 40, hidden, () => (most = Math.max(most, npc.cars.length)));
    const standing = npc.cars.filter(({ jammed = 0 }) => jammed > 10).length;
    return { jam, most, standing };
  }

  it("leave their places to others, up to half as many more as there were", () => {
    const { jam, most, standing } = besideJam(6);
    expect([jam, standing]).toEqual([6, 6]);
    expect(most).toBe(9);
  });

  it(`are never more than the ${MOST_CARS} that can be drawn`, () => {
    expect(besideJam(MOST_CARS).most).toBeLessThanOrEqual(MOST_CARS);
  });
});

describe("cars ahead of a fast player (REQ-026)", () => {
  /** Side streets only, both ways; the player drives north at this speed. */
  function newCars(speed: number, heading = Math.PI) {
    const way = [[1.5, 0] as const, [1.5, -3000] as const];
    const back = [[-1.5, -3000] as const, [-1.5, 0] as const];
    const graph = graphOf([lane(way, 30, [], { to: 0 }), lane(back, 30, [], { to: 1 })]);
    const ring = { min: 60, max: 180, despawn: 200, target: 20 };
    const npc = city(graph, { ...ring, along: { max: 390, despawn: 420 } });
    let z = -1000;
    const ids = new Set<number>();
    const born: { ahead: number; comes: boolean }[] = [];
    const step = Math.cos(heading) * speed;
    const view = () => {
      z += step * DT;
      return alone({
        ...{ x: 1.5, z, car: { x: 1.5, z, heading, speed } },
        canSeeCar: (_, at) => Math.sign(step || -1) * (at - z) > 0 && Math.abs(at - z) < 350,
      });
    };
    // The first cars may be in view: the street was empty.
    npc.step(DT, view());
    npc.cars.forEach(({ id }) => ids.add(id));
    drive(npc, 30, view, () => {
      for (const car of npc.cars) {
        if (ids.has(car.id)) continue;
        ids.add(car.id);
        const place = carPose(graph, car);
        born.push({ ahead: z - place.z, comes: car.lane === 1 });
      }
    });
    return { born, far: born.filter(({ ahead }) => Math.abs(ahead) > 200) };
  }

  it("come towards them from beyond the 350 m that they see", () => {
    const { far } = newCars(14);
    expect(far.length).toBeGreaterThan(3);
    expect(far.every(({ ahead, comes }) => ahead > 340 && comes)).toBe(true);
  });

  it("do not come from so far away when the player is slow", () => {
    const { born, far } = newCars(5);
    expect(born.length).toBeGreaterThan(2);
    expect(far).toEqual([]);
  });
});
