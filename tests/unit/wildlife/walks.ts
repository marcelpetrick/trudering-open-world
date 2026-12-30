// SPDX-License-Identifier: GPL-3.0-or-later
/** A walk through the shipped woods with the herd that lives there, for the tests of CR-21.1. */
import { dangersOf } from "../../../src/game/dangers";
import type { PlayerPlace } from "../../../src/game/playerPlace";
import { WALK_SPEED } from "../../../src/game/walker";
import { createHerd, type Animal } from "../../../src/wildlife/herd";
import { makeHomes } from "../../../src/wildlife/homes";
import type { Spot } from "../../../src/wildlife/places";
import { ROUTES, type loadWoods } from "./realWoods";

/** An animal counts as seen within these metres, this far beside the way, with no trunk between. */
const RANGE = 45;
const VIEW = Math.cos((42 * Math.PI) / 180);
const TRUNK = 0.3;
const CELL = 10;
/** The herd is asked so often (s); the game does it 60 times a second. */
const STEP = 0.1;

export interface Sighting {
  readonly fawns: number;
  readonly wolves: number;
  /** Seconds until the first fawn; undefined: none. */
  readonly first: number | undefined;
}

export function createWalks({ places, collider, trees }: ReturnType<typeof loadWoods>) {
  const cells = new Map<string, Spot[]>();
  const nameOf = (x: number, z: number) => `${Math.floor(x / CELL)} ${Math.floor(z / CELL)}`;
  for (const tree of trees) {
    const name = nameOf(tree.x, tree.z);
    cells.set(name, [...(cells.get(name) ?? []), tree]);
  }
  /** No trunk hides the middle of the animal. */
  function isOpen(from: Spot, to: Spot): boolean {
    const metres = Math.hypot(to.x - from.x, to.z - from.z);
    const [dx, dz] = [(to.x - from.x) / metres, (to.z - from.z) / metres];
    const near = new Set<Spot>();
    for (let way = 0; way <= metres; way += CELL / 2) {
      const [x, z] = [from.x + way * dx, from.z + way * dz];
      for (const a of [-1, 0, 1])
        for (const b of [-1, 0, 1])
          for (const tree of cells.get(nameOf(x + a * TRUNK, z + b * TRUNK)) ?? []) near.add(tree);
    }
    return ![...near].some(({ x, z }) => {
      const along = (x - from.x) * dx + (z - from.z) * dz;
      const side = Math.abs((x - from.x) * dz - (z - from.z) * dx);
      return along > 1 && along < metres - 0.3 && side < TRUNK;
    });
  }

  /** One walk with the animals of this visit. `each` is called after each step of the herd. */
  return function walk(
    route: keyof typeof ROUTES,
    seed: number,
    speed = WALK_SPEED,
    each: (animals: readonly Animal[], player: Spot) => void = () => undefined,
  ): Sighting {
    const homes = makeHomes(places, seed, collider);
    const herd = createHerd({ places, homes, collider, groundAt: () => 0 }, { seed });
    const seen = new Set<Animal>();
    let first: number | undefined;
    let time = 0;
    const way = ROUTES[route];
    way.slice(1).forEach((to, index) => {
      const from = way[index] as Spot;
      const metres = Math.hypot(to.x - from.x, to.z - from.z);
      const heading = Math.atan2(to.x - from.x, to.z - from.z);
      for (let made = 0; made < metres; made += speed * STEP) {
        const [x, z] = [from.x + made * Math.sin(heading), from.z + made * Math.cos(heading)];
        const player: PlayerPlace = { state: "foot", x, z, heading, speed, height: 0 };
        const inView = (px: number, pz: number) => {
          const [dx, dz] = [px - x, pz - z];
          return dx * Math.sin(heading) + dz * Math.cos(heading) >= VIEW * Math.hypot(dx, dz);
        };
        herd.step(STEP, [player], dangersOf(player, []), inView);
        time += STEP;
        each(herd.animals, player);
        for (const animal of herd.animals) {
          if (seen.has(animal) || Math.hypot(animal.x - x, animal.z - z) > RANGE) continue;
          if (!inView(animal.x, animal.z) || !isOpen(player, animal)) continue;
          seen.add(animal);
          if (animal.kind === "fawn") first ??= time;
        }
      }
    });
    const count = (kind: Animal["kind"]) => [...seen].filter((one) => one.kind === kind).length;
    return { fawns: count("fawn"), wolves: count("wolf"), first };
  };
}
