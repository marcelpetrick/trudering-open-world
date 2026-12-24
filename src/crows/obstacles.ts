// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: what a flying crow turns away from: the goals and the floodlights of the sports ground,
 * and everything that the airplane feels too (the ground, the houses and the trees, plane/solids.ts).
 */
import { FLOODLIGHT, goalSize, type GoalSite, type OrientedSite } from "../street/furniture";
import type { HeightAt } from "../trees/instances";
import type { Contact, Touch } from "./flight";
import { onSportsGround, type Pitch } from "./pitches";

/** The part of plane/solids.ts that the crows use. */
export interface Solids {
  touch(x: number, y: number, z: number, radius: number): number;
  readonly contact: Contact;
}

export interface Obstacles {
  readonly goals: readonly GoalSite[];
  readonly masts: readonly OrientedSite[];
  readonly pitches: readonly Pitch[];
  readonly solids: Solids;
  readonly groundAt: HeightAt;
}

/** Half the thickness of a mast (m). */
const POLE = 0.2;

/** A box that stands on the ground: its middle, its axes and its half sizes. */
interface Box {
  readonly x: number;
  readonly z: number;
  readonly top: number;
  readonly c: number;
  readonly s: number;
  readonly deep: number;
  readonly wide: number;
}

/** How deep a ball sits in a box, with the way out: up or to the nearest side. */
function touchBox(box: Box, x: number, y: number, z: number, radius: number): Contact | undefined {
  const { c, s, deep, wide, top } = box;
  const [dx, dz] = [x - box.x, z - box.z];
  const ahead = dx * c + dz * s;
  const aside = dx * s - dz * c;
  const over = [deep + radius - Math.abs(ahead), wide + radius - Math.abs(aside), top + radius - y];
  const depth = Math.min(...over);
  if (depth <= 0) return undefined;
  if (depth === over[2]) return { depth, nx: 0, ny: 1, nz: 0 };
  if (depth === over[0]) {
    const way = Math.sign(ahead) || 1;
    return { depth, nx: way * c, ny: 0, nz: way * s };
  }
  const way = Math.sign(aside) || 1;
  return { depth, nx: way * s, ny: 0, nz: -way * c };
}

export function createTouch({ goals, masts, pitches, solids, groundAt }: Obstacles): Touch {
  const box = ([x, z, heading]: OrientedSite, height: number, deep: number, wide: number): Box => {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    return { x, z, top: groundAt(x, z) + height, c, s, deep, wide };
  };
  const boxes = [
    // The net hangs behind the line of the goal.
    ...goals.map(([x, z, heading, width]) => {
      const { height, depth } = goalSize(width);
      const middle = [x - (depth / 2) * Math.cos(heading), z - (depth / 2) * Math.sin(heading)];
      return box([...(middle as [number, number]), heading], height, depth / 2, width / 2);
    }),
    ...masts.map((mast) => box(mast, FLOODLIGHT.height, POLE, POLE)),
  ].filter(({ x, z }) => onSportsGround(pitches, x, z));
  return (x, y, z, radius) => {
    let deepest = solids.touch(x, y, z, radius) > 0 ? { ...solids.contact } : undefined;
    for (const one of boxes) {
      const hit = touchBox(one, x, y, z, radius);
      if (hit && hit.depth > (deepest?.depth ?? 0)) deepest = hit;
    }
    return deepest;
  };
}
