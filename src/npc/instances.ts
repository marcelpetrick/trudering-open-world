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
  target.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1], index * 16);
}

export interface SphereTest {
  intersectsSphere(sphere: Sphere): boolean;
}

const sphere = new Sphere();

/**
 * Calls `write` for each item within `maxDistance` (on the ground plane) of the eye whose
 * bounding sphere of `radius` lies in the frustum; returns how many were written.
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
): number {
  let count = 0;
  for (const item of items) {
    if (Math.hypot(item.x - eye.x, item.z - eye.z) > maxDistance) continue;
    sphere.center.set(item.x, item.y + 1, item.z);
    sphere.radius = radius;
    if (frustum && !frustum.intersectsSphere(sphere)) continue;
    write(item, count++);
  }
  return count;
}
