// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: where the sports ground is. The goals of the street data (REQ-069) say it: two big goals
 * in a row are the ends of one pitch. So a new map moves the crows too. Big goals farther away, as
 * on the meadow of a school, make no pitch.
 */
import { goalSize, type GoalSite } from "../street/furniture";

export interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface Pitch extends Spot {
  /** Unit vector from goal to goal. */
  readonly ax: number;
  readonly az: number;
  /** Half the way from goal to goal, and half the width (m). */
  readonly half: number;
  readonly wide: number;
}

/** A pitch is about so wide for its length; the data has no width. */
const WIDTH_SHARE = 0.65;
/** The running track, the benches and the ways beside a pitch belong to the ground (m). */
const MARGIN = 20;
/** The crows keep off the last tenth in front of each line. */
const GRASS = 0.9;
/** Only the goals of real pitches are so high (m); the others stand in school yards and parks. */
const BIG = goalSize(7.32).height;

/** The goals of the sports ground stand up to so far from its middle (m). */
const GROUND_REACH = 250;

/** `ground` is the middle of the sports ground; without it, all big goals count. */
export function readPitches(goals: readonly GoalSite[], ground?: Spot): Pitch[] {
  const big = goals.filter(
    ([x, z, , width]) =>
      goalSize(width).height === BIG &&
      (!ground || Math.hypot(x - ground.x, z - ground.z) <= GROUND_REACH),
  );
  const pitches: Pitch[] = [];
  for (let i = 0; i + 1 < big.length; i += 2) {
    const [[x0, z0], [x1, z1]] = [big[i] as GoalSite, big[i + 1] as GoalSite];
    const half = Math.hypot(x1 - x0, z1 - z0) / 2;
    pitches.push({
      x: (x0 + x1) / 2,
      z: (z0 + z1) / 2,
      ax: (x1 - x0) / (2 * half),
      az: (z1 - z0) / (2 * half),
      half,
      wide: half * WIDTH_SHARE,
    });
  }
  return pitches;
}

/** True on a pitch and up to `margin` metres around it. */
export function onSportsGround(
  pitches: readonly Pitch[],
  x: number,
  z: number,
  margin = MARGIN,
): boolean {
  return pitches.some((pitch) => {
    const [dx, dz] = [x - pitch.x, z - pitch.z];
    const along = Math.abs(dx * pitch.ax + dz * pitch.az);
    const across = Math.abs(dz * pitch.ax - dx * pitch.az);
    return along <= pitch.half + margin && across <= pitch.wide + margin;
  });
}

/** A place on the grass: a and b from 0 to 1 go along the pitch and across it. */
export function pointOnPitch({ x, z, ax, az, half, wide }: Pitch, a: number, b: number): Spot {
  const along = (2 * a - 1) * half * GRASS;
  const across = (2 * b - 1) * wide * GRASS;
  return { x: x + along * ax - across * az, z: z + along * az + across * ax };
}
