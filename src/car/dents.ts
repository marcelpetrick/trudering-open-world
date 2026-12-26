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
  const a = first * 3;
  const [ax, ay, az] = [
    positions[a] as number,
    positions[a + 1] as number,
    positions[a + 2] as number,
  ];
  const ux = (positions[a + 3] ?? 0) - ax;
  const uy = (positions[a + 4] ?? 0) - ay;
  const uz = (positions[a + 5] ?? 0) - az;
  const vx = (positions[a + 6] ?? 0) - ax;
  const vy = (positions[a + 7] ?? 0) - ay;
  const vz = (positions[a + 8] ?? 0) - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  for (let at = a; at < a + 9; at += 3) {
    normals[at] = nx / length;
    normals[at + 1] = ny / length;
    normals[at + 2] = nz / length;
  }
}

/** Tells whether a dent at the centre moves any vertex of a mesh with these original places. */
export function dentReaches(original: Float32Array, [x, y, z]: Vec3): boolean {
  for (let base = 0; base < original.length; base += 3) {
    const dx = (original[base] as number) - x;
    const dy = (original[base + 1] ?? 0) - y;
    const dz = (original[base + 2] ?? 0) - z;
    if (dx * dx + dy * dy + dz * dz < DENT_RADIUS ** 2) return true;
  }
  return false;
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
  // The corners of a triangle follow each other, so one number tells whether it is listed.
  const touched: number[] = [];
  let moved = 0;
  for (let vertex = 0; vertex < original.length / 3; vertex++) {
    const base = vertex * 3;
    const ox = original[base] as number;
    const oy = original[base + 1] ?? 0;
    const oz = original[base + 2] ?? 0;
    const [ax, ay, az] = [ox - centre[0], oy - centre[1], oz - centre[2]];
    const distance = Math.sqrt(ax * ax + ay * ay + az * az);
    if (distance >= DENT_RADIUS) continue;
    const push = depth * (1 - distance / DENT_RADIUS);
    // Fold the wide sheet around the lateral crush line rather than only translating it.
    const fold = crumple ? Math.sin(ox * 12 + oz * 9) * push * 0.55 : 0;
    let dx = (positions[base] ?? 0) - ox + direction[0] * push;
    let dy = (positions[base + 1] ?? 0) - oy + direction[1] * push + fold;
    let dz = (positions[base + 2] ?? 0) - oz + direction[2] * push;
    const offset = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (offset > DENT_CAP) {
      const scale = DENT_CAP / offset;
      dx *= scale;
      dy *= scale;
      dz *= scale;
    }
    if (base + 3 > positions.length) throw new RangeError(`Vertex ${vertex} has no place.`);
    positions[base] = ox + dx;
    positions[base + 1] = oy + dy;
    positions[base + 2] = oz + dz;
    const first = vertex - (vertex % 3);
    if (touched.at(-1) !== first) touched.push(first);
    moved++;
  }
  for (const first of touched) faceNormal(positions, normals, first);
  return moved;
}
