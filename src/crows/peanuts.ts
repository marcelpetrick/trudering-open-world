// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: the peanuts. A handful leaves the hand in an arc, bounces in the grass and lies there
 * until a crow takes it. Pure numbers in fixed steps; the same seed gives the same throw.
 */
import type { Rng } from "../npc/rng";

export interface Peanut {
  readonly id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** How it lies, for the picture (rad). */
  yaw: number;
  tumble: number;
  lies: boolean;
  /** Seconds since the throw. */
  age: number;
  /** The crow that has it in its bill. */
  holder?: number;
}

/** Where the hand opens and where the figure looks (three.js yaw). */
export interface Hand {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
}

/** The fewest and the most peanuts of a throw. */
export const HANDFUL = [8, 12] as const;
/** So many lie or fly at a time; the oldest ones go first. */
export const MOST_PEANUTS = 36;
/** Nobody wants an old peanut (s). */
export const PEANUT_AGE = 120;
/** Half the thickness of a peanut (m). */
const RADIUS = 0.012;
const GRAVITY = 9.81;
/** What the grass leaves of the speed at a bounce: up, and along the ground. */
const BOUNCE = 0.32;
const DRAG = 0.45;
/** Slower than this (m/s) up it does not bounce again. */
const SETTLES = 0.35;
/** Speed along the ground and up (m/s), and the spread to each side (rad). */
const PACE = [2.9, 5.1] as const;
const LIFT = [2, 3.4] as const;
const SPREAD = 0.42;

export function throwPeanuts(hand: Hand, rng: Rng, firstId: number): Peanut[] {
  const [least, most] = HANDFUL;
  const count = least + rng.int(most - least + 1);
  return Array.from({ length: count }, (_, i) => {
    const way = hand.heading + rng.range(-SPREAD, SPREAD);
    const pace = rng.range(...PACE);
    return {
      id: firstId + i,
      x: hand.x,
      y: hand.y,
      z: hand.z,
      vx: Math.sin(way) * pace,
      vy: rng.range(...LIFT),
      vz: Math.cos(way) * pace,
      yaw: rng.range(0, 2 * Math.PI),
      tumble: rng.range(0, 2 * Math.PI),
      lies: false,
      age: 0,
    };
  });
}

/** One step of a peanut that nobody holds. */
export function stepPeanut(
  nut: Peanut,
  dt: number,
  groundAt: (x: number, z: number) => number,
): void {
  nut.age += dt;
  if (nut.lies || nut.holder !== undefined) return;
  nut.vy -= GRAVITY * dt;
  nut.x += nut.vx * dt;
  nut.y += nut.vy * dt;
  nut.z += nut.vz * dt;
  nut.tumble += 9 * dt;
  const floor = groundAt(nut.x, nut.z) + RADIUS;
  if (nut.y > floor) return;
  nut.y = floor;
  nut.vx *= DRAG;
  nut.vz *= DRAG;
  nut.vy *= -BOUNCE;
  if (nut.vy >= SETTLES) return;
  Object.assign(nut, { vx: 0, vy: 0, vz: 0, tumble: 0, lies: true });
}

/** The peanuts that stay: not too old, and no more than fit. A held one always stays. */
export function freshPeanuts(nuts: readonly Peanut[]): Peanut[] {
  const kept = nuts.filter(({ age, holder }) => holder !== undefined || age < PEANUT_AGE);
  let extra = kept.length - MOST_PEANUTS;
  return kept.filter(({ holder }) => holder !== undefined || extra-- <= 0);
}
