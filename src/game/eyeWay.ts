// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How far the eye of a camera gets from what it looks at before a wall, a crown or the ground: for the
 * airplane (REQ-057) and for the look around from a vehicle (REQ-061). Pure.
 */
interface Spot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** What stops the eye: how deep a ball sits in the nearest surface, 0 when it is free. */
export interface Touch {
  readonly touch: (x: number, y: number, z: number, radius: number) => number;
}

/** The ball around the eye, wide enough for the near clip plane, in metres. */
export const EYE_RADIUS = 0.35;
/** Distance between two tested places of the eye, in metres. */
const PROBE = 0.3;
const FREE = 1e-4;

/** How far the eye gets out from the target along the unit vector `way`, at most `most`. */
export function freeWay(target: Spot, way: Spot, most: number, solids: Touch) {
  let free = 0;
  while (free < most) {
    const next = Math.min(most, free + PROBE);
    const x = target.x + next * way.x;
    const y = target.y + next * way.y;
    const z = target.z + next * way.z;
    if (solids.touch(x, y, z, EYE_RADIUS) > FREE) break;
    free = next;
  }
  return free;
}
