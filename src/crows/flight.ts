// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: how a crow flies. It steers towards a place, keeps apart from the others, goes along with
 * them while they circle, and turns away from trees, masts, goals and houses in front of it.
 */
export interface Spot3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The moving body of a crow; heading is the three.js yaw. */
export interface Flyer {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  pitch: number;
  roll: number;
}

/** What is in the way: how deep a ball sits in it, and the unit way out. */
export interface Contact {
  readonly depth: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
}
export type Touch = (x: number, y: number, z: number, radius: number) => Contact | undefined;

/** Speeds in m/s. */
export const CRUISE = 9;
const SLOWEST = 1.5;
/** Nothing makes it faster than this. */
const FASTEST = 12;
/** From so many metres before the goal it slows down: 1 m/s less per 1 / SLOW metres. */
const SLOW = 1.2;
/** How fast the velocity follows the wish (1/s), and the strongest push (m/s²). */
const GRIP = 4;
const FORCE = 16;
/** The approach comes down 4 m per 10 m, from at most 14 m above the place. */
const GLIDE = 0.4;
const APPROACH_TOP = 14;
/** It looks so far ahead (s) for things in its way, with so much room around it (m). */
const LOOK_AHEAD = [0.05, 0.3, 0.6] as const;
const ROOM = 1.3;
const TURN_AWAY = 9;
/** So near its goal (m) nothing pushes it away: the goal can be the tree itself. */
const FINAL = 3;
/** It has arrived (m). */
export const ARRIVED = 0.35;
/** Distance to the neighbours (m): apart below the first one, together below the second one. */
const APART = 2;
const TOGETHER = 12;

/** The shortest turn from one heading to another (rad). */
export const turnTo = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Where to aim now on the way down to `goal`: above it while it is still far. */
export function approach(from: Spot3, goal: Spot3): Spot3 {
  const flat = Math.hypot(goal.x - from.x, goal.z - from.z);
  return { x: goal.x, y: goal.y + Math.min(APPROACH_TOP, flat * GLIDE), z: goal.z };
}

/** The place that a crow of a circling flock aims at; each one has its own angle and height. */
export function circleSpot(middle: Spot3, radius: number, angle: number, lift: number): Spot3 {
  return {
    x: middle.x + Math.sin(angle) * radius,
    y: middle.y + lift,
    z: middle.z + Math.cos(angle) * radius,
  };
}

/** The pull of the neighbours in m/s: away from close ones, and along with those farther away. */
export function flockPull(me: Flyer, others: readonly Flyer[]): [number, number, number] {
  let [x, y, z] = [0, 0, 0];
  for (const other of others) {
    if (other === me) continue;
    const dx = me.x - other.x;
    const dy = me.y - other.y;
    const dz = me.z - other.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (distance >= TOGETHER) continue;
    if (distance < APART) {
      const push = (3 * (APART - distance)) / Math.max(distance, 0.05);
      x += dx * push;
      y += dy * push;
      z += dz * push;
    } else {
      x += (other.vx - me.vx) * 0.04;
      y += (other.vy - me.vy) * 0.04;
      z += (other.vz - me.vz) * 0.04;
    }
  }
  return [x, y, z];
}

/** The push away from what is in front, in m/s; it goes round things and rather over them. */
function avoid(me: Flyer, touch: Touch): [number, number, number] {
  let [x, y, z] = [0, 0, 0];
  for (const ahead of LOOK_AHEAD) {
    const hit = touch(me.x + me.vx * ahead, me.y + me.vy * ahead, me.z + me.vz * ahead, ROOM);
    if (!hit) continue;
    const push = hit.depth * TURN_AWAY;
    x += hit.nx * push;
    y += (Math.max(0, hit.ny) + 0.25) * push;
    z += hit.nz * push;
  }
  return [x, y, z];
}

/** One step towards `aim`. `goal` is where it lands in the end; undefined while it circles. */
export function fly(
  me: Flyer,
  aim: Spot3,
  goal: Spot3 | undefined,
  others: readonly Flyer[],
  touch: Touch,
  dt: number,
): void {
  const [dx, dy, dz] = [aim.x - me.x, aim.y - me.y, aim.z - me.z];
  const distance = Math.max(Math.hypot(dx, dy, dz), 1e-6);
  const left = goal ? Math.hypot(goal.x - me.x, goal.y - me.y, goal.z - me.z) : Infinity;
  const speed = Math.min(CRUISE, Math.max(SLOWEST, left * SLOW));
  const near = left < FINAL;
  const flock = near ? [0, 0, 0] : flockPull(me, others);
  const away = near ? [0, 0, 0] : avoid(me, touch);
  const wish = [dx, dy, dz].map(
    (d, i) => (d / distance) * speed + (flock[i] as number) + (away[i] as number),
  ) as [number, number, number];
  const over = Math.max(1, Math.hypot(...wish) / FASTEST);
  for (const i of [0, 1, 2] as const) wish[i] /= over;
  const change = [wish[0] - me.vx, wish[1] - me.vy, wish[2] - me.vz].map((v) => v * GRIP);
  const force = Math.hypot(...change);
  const share = (Math.min(force, FORCE) / Math.max(force, 1e-6)) * dt;
  me.vx += (change[0] as number) * share;
  me.vy += (change[1] as number) * share;
  me.vz += (change[2] as number) * share;
  me.x += me.vx * dt;
  me.y += me.vy * dt;
  me.z += me.vz * dt;
  lean(me, dt);
}

/** The body turns into its way, banks in the turn and lifts its bill when it climbs. */
function lean(me: Flyer, dt: number): void {
  const flat = Math.hypot(me.vx, me.vz);
  const turn = flat > 0.4 ? turnTo(me.heading, Math.atan2(me.vx, me.vz)) : 0;
  const soft = 1 - Math.exp(-7 * dt);
  me.heading += turn * soft;
  const bank = Math.max(-0.9, Math.min(0.9, -turn * 1.4));
  me.roll += (bank - me.roll) * soft;
  const climb = Math.max(-0.7, Math.min(0.8, Math.atan2(me.vy, Math.max(flat, 2)) * 0.7));
  me.pitch += (climb - me.pitch) * soft;
}
