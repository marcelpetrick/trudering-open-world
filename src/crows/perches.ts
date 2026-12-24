// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: where the crows sit: on the bars of the goals, on the lamps of the floodlights and on the
 * tops of the trees around the pitches. The places come from the street data and the tree data.
 */
import { FLOODLIGHT, goalSize, type GoalSite, type OrientedSite } from "../street/furniture";
import { plantShape, type HeightAt, type PlantRecord } from "../trees/instances";
import { onSportsGround, type Pitch } from "./pitches";

export interface Perch {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Where the crow looks first: three.js yaw, 0 faces +z. */
  readonly heading: number;
  /** The goal or the mast (as in src/street/things.ts), or the row of the tree. */
  readonly on: string | number;
}

/** Places on a goal and on a mast, in metres to the side of its middle. */
const ON_GOAL = [-2.6, -0.7, 1.1, 2.9];
const ON_MAST = [-1.35, 0.5];
/** The bar of a goal is so thick; the lamps end so far below the top of the mast (m). */
const BAR = 0.12;
const LAMP_DROP = 0.05;
/** Trees up to so far around the pitches, and so high, are looked at (m). */
const TREE_REACH = 45;
const TREE_HEIGHT = [7, 24] as const;
const MOST_TREES = 40;
/** A crow sits a little below the very tip, which bends under it. */
const TIP = 0.985;

/** `ahead` metres along a heading of the street data (from +x toward +z) and `aside` across it. */
function from([x, z, heading]: OrientedSite, ahead: number, aside: number) {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  return { x: x + ahead * c + aside * s, z: z + ahead * s - aside * c };
}

export function thingPerches(
  goals: readonly GoalSite[],
  masts: readonly OrientedSite[],
  pitches: readonly Pitch[],
  groundAt: HeightAt,
): Perch[] {
  const here = ([x, z]: readonly number[]) => onSportsGround(pitches, x as number, z as number);
  const perches = goals.flatMap(([x, z, heading, width], index) => {
    if (!here([x, z])) return [];
    const top = groundAt(x, z) + goalSize(width).height + BAR;
    return ON_GOAL.filter((aside) => Math.abs(aside) < width / 2).map((aside): Perch => {
      const spot = from([x, z, heading], 0, aside);
      return { ...spot, y: top, heading: Math.PI / 2 - heading, on: `goal:${index}` };
    });
  });
  masts.forEach((mast, index) => {
    const [x, z, heading] = mast;
    if (!here(mast)) return;
    const y = groundAt(x, z) + FLOODLIGHT.height - LAMP_DROP;
    for (const aside of ON_MAST) {
      const spot = from(mast, 0.1, aside);
      perches.push({ ...spot, y, heading: Math.PI / 2 - heading, on: `floodlight:${index}` });
    }
  });
  return perches;
}

/** The top of every n-th tree around the pitches, at most MOST_TREES. */
export function treePerches(
  trees: readonly PlantRecord[],
  pitches: readonly Pitch[],
  groundAt: HeightAt,
): Perch[] {
  const [low, high] = TREE_HEIGHT;
  const near = trees.flatMap((tree, row) => {
    const { x, z, height } = tree;
    const fits = height >= low && height <= high;
    return fits && onSportsGround(pitches, x, z, TREE_REACH) ? [{ tree, row }] : [];
  });
  const every = Math.max(1, Math.ceil(near.length / MOST_TREES));
  return near
    .filter((_, index) => index % every === 0)
    .map(({ tree, row }): Perch => {
      const { yaw, lean } = plantShape(tree);
      const up = tree.height * TIP;
      const out = up * Math.sin(lean);
      return {
        x: tree.x + out * Math.sin(yaw),
        y: groundAt(tree.x, tree.z) + up * Math.cos(lean),
        z: tree.z + out * Math.cos(yaw),
        heading: yaw,
        on: row,
      };
    });
}
