// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Dents and hazard lights of NPC cars that the player's car hit (owner 2026-12-15). Pure maths
 * on vertex arrays; wrecks.ts applies it to the meshes.
 */

/** Vertices further than this (m) from the impact point keep their shape. */
export const DENT_RADIUS = 0.6;
/** No vertex moves further than this (m) from its original place, however many hits. */
export const MAX_DENT = 0.3;
/** Dent depth (m) per m/s of impact speed. */
const DENT_PER_SPEED = 0.025;
/** One on-off cycle of the hazard lights in s (about 85 flashes a minute). */
export const HAZARD_PERIOD = 0.7;

/** A dent in the car frame: the impact point and the unit direction the body is pushed. */
export interface Dent {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly depth: number;
}

export function dentDepth(impactSpeed: number): number {
  return Math.min(MAX_DENT, Math.max(0, impactSpeed) * DENT_PER_SPEED);
}

/**
 * Adds a dent to the per-vertex offsets of the rest positions (x, y, z triples). The push
 * fades smoothly to zero at DENT_RADIUS; each offset is capped at MAX_DENT.
 */
export function applyDent(rest: ArrayLike<number>, offsets: Float32Array, dent: Dent): void {
  // Squared distances: Math.hypot is slow, and this runs over every vertex in a crash frame.
  const reach = DENT_RADIUS * DENT_RADIUS;
  for (let i = 0; i < rest.length; i += 3) {
    const ex = (rest[i] ?? 0) - dent.x;
    const ey = (rest[i + 1] ?? 0) - dent.y;
    const ez = (rest[i + 2] ?? 0) - dent.z;
    const near = ex * ex + ey * ey + ez * ez;
    if (near >= reach) continue;
    const weight = (1 - near / reach) ** 2 * dent.depth;
    const x = (offsets[i] ?? 0) + dent.dx * weight;
    const y = (offsets[i + 1] ?? 0) + dent.dy * weight;
    const z = (offsets[i + 2] ?? 0) + dent.dz * weight;
    const scale = Math.min(1, MAX_DENT / Math.sqrt(x * x + y * y + z * z));
    offsets[i] = x * scale;
    offsets[i + 1] = y * scale;
    offsets[i + 2] = z * scale;
  }
}

/** A world direction (x, z) in the frame of a car with this heading (the car faces +z). */
export function turnToCarFrame(heading: number, dx: number, dz: number): [number, number] {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return [c * dx - s * dz, s * dx + c * dz];
}

/** A world point (x, z) in the frame of the car at `pose`. */
export function toCarFrame(
  pose: { readonly x: number; readonly z: number; readonly heading: number },
  x: number,
  z: number,
): [number, number] {
  return turnToCarFrame(pose.heading, x - pose.x, z - pose.z);
}

/** True while the hazard lights are on, `time` s after the crash. */
export function hazardLit(time: number): boolean {
  return time % HAZARD_PERIOD < HAZARD_PERIOD / 2;
}
