// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Leaving the airplane (REQ-071). Near the ground the player steps out beside it. Higher up the
 * figure glides down on a small parachute: it sinks, steers a little and drifts by itself away
 * from a place where it cannot stand. It goes around or over houses and crowns, never through
 * them. Pure, in fixed 60 Hz steps.
 */
import { RADIUS, STEP } from "../game/walker";
import { PLANE_RADIUS } from "./flight";
import { landingSpot } from "./landing";

/** Up to this height of the airplane above the ground the player steps out beside it, in metres. */
export const GROUND_EXIT_HEIGHT = 3;
/** The nearest place beside the airplane, in metres. */
export const BESIDE = PLANE_RADIUS + RADIUS;
/** Speeds of the parachute in m/s: down, with the stick, by itself sideways and up. */
export const SINK = 4;
export const STEER = 2.5;
const DRIFT = 5;
const LIFT = 3;
/** After this long the figure stands on the nearest free place in any case. */
export const LONGEST_STEPS = 90 / STEP;
/** The figure in the air is a ball around its middle, in metres. */
const MIDDLE = 1;
const BALL = 0.4;
/** Nothing reaches higher above the ground, in metres; and the gap between two tests of a column. */
const TALLEST = 60;
const SAMPLE = 0.7;
/** Without a free place in reach, it is looked for again only this often, in steps. */
const LOOK_AGAIN = 30;

interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface ChuteWorld {
  readonly groundAt: (x: number, z: number) => number;
  /** True when a ball at this place is in a wall, a roof, a crown or the ground. */
  readonly touches: (x: number, y: number, z: number, radius: number) => boolean;
  /** A free place to stand: no house, trunk, vehicle or person, inside the area. */
  readonly canStand: (x: number, z: number) => boolean;
}

export interface Chute extends Spot {
  /** The height of the feet. */
  readonly y: number;
  readonly heading: number;
  readonly steps: number;
  /** Where it drifts to while it cannot come down here. */
  readonly target: Spot | undefined;
}

export type Exit =
  | { readonly chute: Chute; readonly spot?: undefined }
  | { readonly chute?: undefined; readonly spot: Spot | undefined };

/** Out of the airplane: beside it on the ground, or with the parachute where it is. */
export function exitPlane(
  plane: Spot & { readonly y: number; readonly heading: number },
  { groundAt, canStand }: ChuteWorld,
): Exit {
  const { x, y, z, heading } = plane;
  if (y - groundAt(x, z) > GROUND_EXIT_HEIGHT) {
    return { chute: { x, y, z, heading, steps: 0, target: undefined } };
  }
  const beside = (px: number, pz: number) =>
    Math.hypot(px - x, pz - z) >= BESIDE && canStand(px, pz);
  return { spot: landingSpot(plane, beside) };
}

/** True when the figure can sink from the height `y` to a free place at (x, z). */
function isOpen(world: ChuteWorld, x: number, z: number, y: number): boolean {
  if (!world.canStand(x, z)) return false;
  const ground = world.groundAt(x, z);
  const top = Math.min(y - ground, TALLEST);
  for (let height = 0; height < top + SAMPLE; height += SAMPLE) {
    if (world.touches(x, ground + MIDDLE + Math.min(height, top), z, BALL)) return false;
  }
  return true;
}

/** Sinks, steered a little towards the wish, a direction no longer than 1. */
function sink(chute: Chute, wish: Spot, world: ChuteWorld): Chute {
  const steered = wish.x !== 0 || wish.z !== 0;
  let x = chute.x + wish.x * STEER * STEP;
  let z = chute.z + wish.z * STEER * STEP;
  if (!isOpen(world, x, z, chute.y)) ({ x, z } = chute);
  return {
    ...chute,
    x,
    y: Math.max(world.groundAt(x, z), chute.y - SINK * STEP),
    z,
    heading: steered ? Math.atan2(wish.x, wish.z) : chute.heading,
    target: undefined,
  };
}

/** One step towards a free place; up where something is in the way. */
function drift(chute: Chute, world: ChuteWorld): Chute {
  const { x, y, z } = chute;
  const open = (px: number, pz: number) => isOpen(world, px, pz, y);
  let { target } = chute;
  if (target ? !open(target.x, target.z) : chute.steps % LOOK_AGAIN === 1) {
    target = landingSpot(chute, open);
  }
  if (!target) return { ...chute, target };
  const gap = Math.hypot(target.x - x, target.z - z);
  const share = Math.min(1, (DRIFT * STEP) / gap);
  const nx = x + (target.x - x) * share;
  const nz = z + (target.z - z) * share;
  if (!world.touches(nx, y + MIDDLE, nz, BALL)) return { ...chute, x: nx, z: nz, target };
  const up = y + LIFT * STEP;
  return { ...chute, y: world.touches(x, up + MIDDLE, z, BALL) ? y : up, target };
}

/** One fixed step; `landed` once the figure stands. */
export function stepChute(
  chute: Chute,
  wish: Spot,
  world: ChuteWorld,
): { chute: Chute; landed: boolean } {
  const steps = chute.steps + 1;
  const now = { ...chute, steps };
  if (steps >= LONGEST_STEPS) {
    const spot = landingSpot(now, world.canStand) ?? now;
    const { x, z } = spot;
    return { chute: { ...now, x, y: world.groundAt(x, z), z }, landed: true };
  }
  if (!isOpen(world, now.x, now.z, now.y)) return { chute: drift(now, world), landed: false };
  const next = sink(now, wish, world);
  return { chute: next, landed: next.y <= world.groundAt(next.x, next.z) };
}
