// SPDX-License-Identifier: GPL-3.0-or-later
/** A small yard for the tests of the balloons: a flat street with houses, trees and street furniture. */
import {
  createWorldCarGrid,
  withPosts,
  type CarCollisionGrid,
  type PointXZ,
} from "../../../src/car/collision";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife, type StreetLifeData } from "../../../src/street/furniture";
import { collectPosts, createPostField } from "../../../src/street/posts";
import { createThrowSolids } from "../../../src/throws/solids";
import type { PlantRecord, TreeRecord } from "../../../src/trees/instances";
import { house, solidsOf, type Box } from "../plane/fixtures";

export interface Yard {
  readonly houses?: readonly Box[];
  readonly trees?: readonly TreeRecord[];
  readonly bushes?: readonly PlantRecord[];
  readonly street?: Partial<StreetLifeData>;
  readonly groundAt?: (x: number, z: number) => number;
}

/** A straight line of a fence or a hedge. */
export const line = (a: PointXZ, b: PointXZ, h: number) => ({ p: [a, b], h });

export function yardOf({ houses = [], trees = [], bushes = [], ...rest }: Yard = {}) {
  const { groundAt = () => 0 } = rest;
  const street = { ...emptyStreetLife(), ...rest.street };
  const posts = createPostField(collectPosts(street, []));
  const breakables = createBreakables({
    grid: withPosts(createWorldCarGrid([], trees), posts.posts),
    ...{ street, trees, groundAt },
  });
  const source = { houses: houses.map(house), plants: [...trees, ...bushes], groundAt };
  /** Those of the airplane. */
  const air = solidsOf(source);
  /** What the balloons read instead of the grid of the breakables, after a test has set it. */
  const now: { grid?: CarCollisionGrid } = {};
  const solids = createThrowSolids({
    ...{ solids: air, source, street, posts },
    grid: () => now.grid ?? breakables.grid,
  });
  solids.prepare(0, 0);
  return { solids, breakables, posts, now, groundAt, source, street, air };
}
