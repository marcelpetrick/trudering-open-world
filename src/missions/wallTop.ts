// SPDX-License-Identifier: GPL-3.0-or-later
// How high the wall behind a sign reaches (REQ-050), read from the triangles of the houses. Pure.
import type { BufferGeometry, Sphere } from "three";
import type { Place } from "./places";

/** The wall is looked up in steps of this length over the width of the sign (m). */
const STEP = 0.2;
/** What lies this near to the plane of the sign is its wall; roofs and gutters stand off (m). */
const NEAR = 0.15;

/** A corner of a triangle, seen from the sign: along the wall, out of the wall, and its height. */
type Corner = readonly [along: number, out: number, y: number];

/** True when three values all lie beyond the same end of -limit to limit. */
function beyond(a: number, b: number, c: number, limit: number): boolean {
  return Math.min(a, b, c) > limit || Math.max(a, b, c) < -limit;
}

/** The highest point of a triangle at one place along the wall; undefined off this wall. */
function topAt(corners: readonly Corner[], at: number): number | undefined {
  const heights: number[] = [];
  corners.forEach((from, index) => {
    const to = corners[(index + 1) % 3] as Corner;
    if (from[0] < at === to[0] < at) return;
    const t = (at - from[0]) / (to[0] - from[0]);
    if (Math.abs(from[1] + t * (to[1] - from[1])) <= NEAR)
      heights.push(from[2] + t * (to[2] - from[2]));
  });
  // Both ends of the cut lie on the wall; a roof has at most one there.
  return heights.length === 2 ? Math.max(...heights) : undefined;
}

/**
 * The top of the wall at the lowest place behind a sign of this width. Infinity where the houses
 * have no wall there. `houses` are plain triangles in world space with their bounding spheres.
 */
export function wallTop(
  houses: readonly BufferGeometry[],
  { x, z, heading }: Place["sign"],
  width: number,
): number {
  const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
  const reach = width / 2;
  const tops = Array.from({ length: Math.round(width / STEP) + 1 }, () => -Infinity);
  for (const geometry of houses) {
    const { center, radius } = geometry.boundingSphere as Sphere;
    if (Math.hypot(center.x - x, center.z - z) > radius + reach) continue;
    const position = geometry.getAttribute("position");
    const along = (index: number) =>
      (position.getZ(index) - z) * cos - (position.getX(index) - x) * sin;
    const out = (index: number) =>
      (position.getX(index) - x) * cos + (position.getZ(index) - z) * sin;
    for (let first = 0; first < position.count; first += 3) {
      const [second, third] = [first + 1, first + 2];
      // Nearly every triangle ends here, so the signs cost little load time.
      if (beyond(out(first), out(second), out(third), NEAR)) continue;
      if (beyond(along(first), along(second), along(third), reach)) continue;
      const corners = [first, second, third].map((index): Corner => [
        along(index),
        out(index),
        position.getY(index),
      ]);
      tops.forEach((top, step) => {
        tops[step] = Math.max(top, topAt(corners, step * STEP - reach) ?? top);
      });
    }
  }
  return Math.min(...tops.filter((top) => top > -Infinity));
}
