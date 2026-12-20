// SPDX-License-Identifier: GPL-3.0-or-later
/** Crash dents: vertex deformation of a non-indexed mesh around an impact point. */

/** Size of one dent (m): its radius and the depth at its centre. */
export const DENT_RADIUS = 1.5;
export const DENT_DEPTH = 0.06;
/** No vertex moves farther than this (m) from its original place, however many crashes. */
export const DENT_CAP = 0.6;

type Vec3 = readonly [number, number, number];

/** Sets the three normals of a triangle to its face normal. */
function faceNormal(positions: Float32Array, normals: Float32Array, first: number): void {
  const at = (vertex: number, axis: number) => positions[(first + vertex) * 3 + axis] ?? 0;
  const ux = at(1, 0) - at(0, 0);
  const uy = at(1, 1) - at(0, 1);
  const uz = at(1, 2) - at(0, 2);
  const vx = at(2, 0) - at(0, 0);
  const vy = at(2, 1) - at(0, 1);
  const vz = at(2, 2) - at(0, 2);
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz) || 1;
  for (let vertex = 0; vertex < 3; vertex++) {
    normals.set([nx / length, ny / length, nz / length], (first + vertex) * 3);
  }
}

/**
 * Pushes every vertex within DENT_RADIUS of the centre along the unit direction, by
 * depth × (1 − distance / radius). The distance is measured at the original place, so
 * repeated dents add up smoothly; the total move is capped at DENT_CAP. Triangles that
 * moved get flat face normals, which shows the crumple. Returns the number of moved vertices.
 */
export function dentPositions(
  positions: Float32Array,
  normals: Float32Array,
  original: Float32Array,
  centre: Vec3,
  direction: Vec3,
  depth: number,
  crumple = false,
): number {
  const touched = new Set<number>();
  let moved = 0;
  for (let vertex = 0; vertex < original.length / 3; vertex++) {
    const base = vertex * 3;
    const ox = original[base] ?? 0;
    const oy = original[base + 1] ?? 0;
    const oz = original[base + 2] ?? 0;
    const distance = Math.hypot(ox - centre[0], oy - centre[1], oz - centre[2]);
    if (distance >= DENT_RADIUS) continue;
    const push = depth * (1 - distance / DENT_RADIUS);
    // Fold the wide sheet around the lateral crush line rather than only translating it.
    const fold = crumple ? Math.sin(ox * 12 + oz * 9) * push * 0.55 : 0;
    let dx = (positions[base] ?? 0) - ox + direction[0] * push;
    let dy = (positions[base + 1] ?? 0) - oy + direction[1] * push + fold;
    let dz = (positions[base + 2] ?? 0) - oz + direction[2] * push;
    const offset = Math.hypot(dx, dy, dz);
    if (offset > DENT_CAP) {
      const scale = DENT_CAP / offset;
      dx *= scale;
      dy *= scale;
      dz *= scale;
    }
    positions.set([ox + dx, oy + dy, oz + dz], base);
    touched.add(vertex - (vertex % 3));
    moved++;
  }
  for (const first of touched) faceNormal(positions, normals, first);
  return moved;
}
