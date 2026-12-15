// SPDX-License-Identifier: GPL-3.0-or-later
/** Car parts thrown by the explosion: gravity, a bouncy landing and rest on the ground. */

export const GRAVITY = 9.81;
/** Share of the falling speed kept by a bounce, and of the sliding speed and spin. */
const BOUNCE = 0.3;
const FRICTION = 0.6;
/** A landed part slower than this (m/s) up and along the ground lies still. */
const REST_BOUNCE = 0.5;
const REST_SLIDE = 0.2;

export interface Debris {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  /** Turn rate in rad/s and the turn so far. */
  readonly spin: number;
  readonly angle: number;
}

/** Height (m) of the ground at a point; the part lands where it comes down. */
export type GroundHeight = (x: number, z: number) => number;

export function stepDebris(piece: Debris, dt: number, groundAt: GroundHeight): Debris {
  const vy = piece.vy - GRAVITY * dt;
  const next = {
    ...piece,
    x: piece.x + piece.vx * dt,
    y: piece.y + vy * dt,
    z: piece.z + piece.vz * dt,
    vy,
    angle: piece.angle + piece.spin * dt,
  };
  const ground = groundAt(next.x, next.z);
  if (next.y > ground) return next;
  const landed = {
    ...next,
    y: ground,
    vx: next.vx * FRICTION,
    vy: Math.max(0, -vy * BOUNCE),
    vz: next.vz * FRICTION,
    spin: next.spin * FRICTION,
  };
  const resting = landed.vy < REST_BOUNCE && Math.hypot(landed.vx, landed.vz) < REST_SLIDE;
  return resting ? { ...landed, vx: 0, vy: 0, vz: 0, spin: 0 } : landed;
}
