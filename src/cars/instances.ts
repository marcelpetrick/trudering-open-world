// SPDX-License-Identifier: GPL-3.0-or-later
/** Packing of the visible NPCs into instance buffers. */
import { Sphere } from "three";

/** Writes a turn about y by `heading` and a position as a column-major 4x4 matrix. */
export function writeTransform(
  target: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
  heading: number,
): void {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  // Value by value: this runs for every person in every frame, and a list would be garbage (REQ-073).
  const at = index * 16;
  target.fill(0, at, at + 16);
  target[at] = c;
  target[at + 2] = -s;
  target[at + 5] = 1;
  target[at + 8] = s;
  target[at + 10] = c;
  target[at + 12] = x;
  target[at + 13] = y;
  target[at + 14] = z;
  target[at + 15] = 1;
}

export interface SphereTest {
  intersectsSphere(sphere: Sphere): boolean;
}

const sphere = new Sphere();

/**
 * Calls `write` for each item within `maxDistance` (on the ground plane) of the eye whose
 * bounding sphere of `radius` lies in the frustum; returns how many were written. It stops after
 * `most`: the first items in the list have a place before the others.
 */
export function packInstances<
  T extends { readonly x: number; readonly y: number; readonly z: number },
>(
  items: readonly T[],
  eye: { readonly x: number; readonly z: number },
  frustum: SphereTest | undefined,
  maxDistance: number,
  radius: number,
  write: (item: T, slot: number) => void,
  most = Infinity,
): number {
  let count = 0;
  for (const item of items) {
    if (count === most) break;
    if (Math.hypot(item.x - eye.x, item.z - eye.z) > maxDistance) continue;
    sphere.center.set(item.x, item.y + 1, item.z);
    sphere.radius = radius;
    if (frustum && !frustum.intersectsSphere(sphere)) continue;
    write(item, count++);
  }
  return count;
}
