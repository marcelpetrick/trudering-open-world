// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: the entry of the crows. The game loads this module when the player first comes near the
 * sports ground (yard.ts), and gets the flock with its picture.
 */
import type { Object3D } from "three";
import type { Break } from "../street/breakables";
import type { StreetLifeData } from "../street/furniture";
import type { PlantRecord } from "../trees/instances";
import { createFlock } from "./flock";
import { createCrowMeshes } from "./mesh";
import { createTouch, type Solids } from "./obstacles";
import type { Hand } from "./peanuts";
import { thingPerches, treePerches, type Perch } from "./perches";
import type { Pitch } from "./pitches";
import { aroundCrows, type Neighbours } from "./scares";
import type { Crows } from "./yard";

/** How many crows there are. */
export const CROWS = 26;
/** The traffic has seed 1, the police 2, and the errands 3. */
const SEED = 7;
/** So many frames long the houses and trees around are sorted for the flight, one per frame. */
const WARM_FRAMES = 400;

export interface OpenCrows {
  readonly street: Pick<StreetLifeData, "goals" | "floodlights">;
  readonly trees: readonly PlantRecord[];
  readonly pitches: readonly Pitch[];
  readonly groundAt: (x: number, z: number) => number;
  readonly solids: Solids & { warmUp(x: number, z: number): void };
  /** Everything that broke so far (src/street/breakables.ts); the list only grows. */
  readonly breaks: () => readonly Pick<Break, "fallen">[];
  /** True for the row of a tree that hits have bent over (REQ-076). */
  readonly leans: (tree: number) => boolean;
  /** Compiles the shaders, so that the first picture of the crows does not stop the game. */
  readonly compile: (group: Object3D) => Promise<unknown>;
  readonly scene: Pick<Object3D, "add">;
}

/** True while the goal, the mast or the tree of a perch stands upright. */
export function standing(
  breaks: OpenCrows["breaks"],
  leans: OpenCrows["leans"],
): (perch: Perch) => boolean {
  const down = new Set<string | number | undefined>();
  let seen = 0;
  return ({ on }) => {
    const list = breaks();
    for (; seen < list.length; seen++) {
      const fallen = list[seen]?.fallen;
      down.add(fallen?.name ?? fallen?.tree);
    }
    return !down.has(on) && !(typeof on === "number" && leans(on));
  };
}

export async function openCrows(options: OpenCrows) {
  const { street, trees, pitches, groundAt, solids } = options;
  const { goals, floodlights: masts } = street;
  const flock = createFlock(
    {
      pitches,
      perches: [
        ...thingPerches(goals, masts, pitches, groundAt),
        ...treePerches(trees, pitches, groundAt),
      ],
      groundAt,
      touch: createTouch({ goals, masts, pitches, solids, groundAt }),
      stands: standing(options.breaks, options.leans),
    },
    SEED,
    CROWS,
  );
  const meshes = createCrowMeshes(CROWS);
  meshes.update(flock.crows, flock.peanuts, groundAt, 0);
  await options.compile(meshes.group);
  options.scene.add(meshes.group);
  let frames = 0;
  return {
    group: meshes.group,
    flock,
    step(dt: number, neighbours: Neighbours) {
      flock.step(dt, aroundCrows(neighbours, flock.trust, pitches, groundAt));
    },
    feed: (hand: Hand) => flock.feed(hand),
    show(lead: number) {
      if (frames < WARM_FRAMES) {
        const { x, z } = pitches[frames % pitches.length] as Pitch;
        solids.warmUp(x, z);
        frames++;
      }
      meshes.update(flock.crows, flock.peanuts, groundAt, lead);
    },
    takeCalls: () => flock.takeCalls(),
  } satisfies Crows & Record<string, unknown>;
}
export type OpenedCrows = Awaited<ReturnType<typeof openCrows>>;
