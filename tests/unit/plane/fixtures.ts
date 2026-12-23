// SPDX-License-Identifier: GPL-3.0-or-later
import { BoxGeometry, type BufferGeometry } from "three";
import { newPlane, PLANE_RADIUS, stepPlane, type PlaneInput } from "../../../src/plane/flight";
import { STEP } from "../../../src/game/walker";
import { createSolids, type SolidSource } from "../../../src/plane/solids";

export interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly top: number;
}

/** A house as the shadow cells hold it: plain triangles in world space. */
export function house({ x0, x1, z0, z1, top }: Box): BufferGeometry {
  const box = new BoxGeometry(x1 - x0, top + 1, z1 - z0).toNonIndexed();
  box.translate((x0 + x1) / 2, (top - 1) / 2, (z0 + z1) / 2).computeBoundingSphere();
  return box;
}

export const inBox = ({ x0, x1, z0, z1, top }: Box, x: number, y: number, z: number) =>
  x > x0 && x < x1 && z > z0 && z < z1 && y < top;

export const FULL: PlaneInput = { forward: 1, turn: 0, rise: 0, fast: true };
export const DIVE: PlaneInput = { ...FULL, rise: -1 };

export function solidsOf(source: Partial<SolidSource>) {
  return createSolids({ houses: [], plants: [], groundAt: () => 0, ...source });
}

/** Flies for `steps` and hands every position to `check`. */
export function fly(
  from: { x: number; y: number; z: number; heading?: number },
  input: PlaneInput,
  source: Partial<SolidSource>,
  steps: number,
  check: (x: number, y: number, z: number) => void,
) {
  const plane = newPlane(from.x, from.y, from.z, from.heading ?? 0);
  const solids = solidsOf(source);
  let hardest = 0;
  for (let step = 0; step < steps; step++) {
    stepPlane(plane, input, { solids });
    hardest = Math.max(hardest, plane.bump);
    check(plane.x, plane.y, plane.z);
  }
  return { plane, hardest };
}

/**
 * Measures how long a plane stands still while the player flies ahead: the longest time in seconds
 * in which it stays within 0.25 m of one place. Call it once per step.
 */
export function createStandstill() {
  const places: { x: number; y: number; z: number }[] = [];
  let longest = 0;
  return ({ x, y, z }: { x: number; y: number; z: number }, ahead: boolean) => {
    if (!ahead) places.length = 0;
    else places.push({ x, y, z });
    // Only the oldest places that are still near the newest one can start a standstill.
    while (places.length > 0) {
      const [first] = places as [{ x: number; y: number; z: number }];
      if (Math.hypot(first.x - x, first.y - y, first.z - z) < 0.25) break;
      places.shift();
    }
    longest = Math.max(longest, (places.length - 1) * STEP);
    return longest;
  };
}

export { PLANE_RADIUS };
