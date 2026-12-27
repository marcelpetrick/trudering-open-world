// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Leaving the airplane (REQ-071). Near the ground the player steps out beside it. Higher up the
 * figure glides down on a small parachute: it sinks, steers a little and drifts by itself away
 * from a place where it cannot stand. It goes around or over houses and crowns, never through
 * them. Pure, in fixed 60 Hz steps.
 *
 * steerChute is the rule of CR-15: it glides ahead, turns gently and never rises. The game does not
 * call it yet (REQ-071): it takes the place of stepChute when the flight has a module of its own.
 */
import { RADIUS, STEP } from "../game/walker";
import { PLANE_RADIUS } from "./flight";
import { LANDING_RANGE, landingSpot } from "./landing";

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
/** Speeds of steerChute in m/s: ahead, more with W, less with S, and down while it drifts. */
const GLIDE = 2.5;
const FASTER = 1;
const SLOWER = 2;
const DRIFT_SINK = 1;
/** Turn rate in rad/s; a held key turns the course this far from the view, in radians. */
const TURN = 0.8;
const SWING = Math.PI / 3;
/** Lean in the sharpest turn, in radians, and the share of the way to it in one step. */
const LEAN = 0.2;
const LEAN_SHARE = 1 - Math.exp(-6 * STEP);
/** Farther than this above every roof, crown and the ground it glides freely, in metres. */
const FREE_HEIGHT = 8;
/** While it drifts the feet stay this far above them, in metres. */
const DRIFT_GAP = 1;
/** A place this near is reached, in metres. */
const THERE = 1e-6;
/** Ways looked at for a free place. */
const WAYS = 32;
/**
 * The ball that must fit on a way and in a column, and the gap between two tests. A ball of this
 * size every 0.6 m leaves no corner in between that the figure could touch.
 */
const WIDE_BALL = BALL + 0.1;
const WIDE_SAMPLE = 0.6;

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

/** What steerChute asks as well. */
export interface GlideWorld extends ChuteWorld {
  /** Top of the highest roof or crown over or close to (x, z); -Infinity without one. */
  readonly topAt: (x: number, z: number) => number;
  /** True inside the area of the game. */
  readonly inside: (x: number, z: number) => boolean;
}

export interface ChuteInput {
  /** -1 left to 1 right, and -1 slower to 1 faster. */
  readonly strafe: number;
  readonly forward: number;
  /** Where the view looks; the parachute glides there. */
  readonly yaw: number;
}

export interface Chute extends Spot {
  /** The height of the feet. */
  readonly y: number;
  readonly heading: number;
  /** Lean into the turn in radians, positive in a right turn as the bank of the airplane. */
  readonly lean: number;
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
    return { chute: { x, y, z, heading, lean: 0, steps: 0, target: undefined } };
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

/** On the ground after the longest time: at the nearest free place, or here without one. */
function setDown(chute: Chute, world: ChuteWorld): { chute: Chute; landed: boolean } {
  const { x, z } = landingSpot(chute, world.canStand) ?? chute;
  return { chute: { ...chute, x, y: world.groundAt(x, z), z }, landed: true };
}

/** One fixed step; `landed` once the figure stands. */
export function stepChute(
  chute: Chute,
  wish: Spot,
  world: ChuteWorld,
): { chute: Chute; landed: boolean } {
  const steps = chute.steps + 1;
  const now = { ...chute, steps };
  if (steps >= LONGEST_STEPS) return setDown(now, world);
  if (!isOpen(world, now.x, now.z, now.y)) return { chute: drift(now, world), landed: false };
  const next = sink(now, wish, world);
  return { chute: next, landed: next.y <= world.groundAt(next.x, next.z) };
}

const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

/** Turns gently to a course, the short way round, and leans into the turn. */
function face(chute: Chute, course: number): Chute {
  const rounds = (course - chute.heading) / (2 * Math.PI);
  const rest = (rounds - Math.round(rounds)) * 2 * Math.PI;
  const turn = clamp(rest, TURN * STEP);
  const lean = (-LEAN * turn) / (TURN * STEP);
  return {
    ...chute,
    heading: chute.heading + turn,
    lean: chute.lean + (lean - chute.lean) * LEAN_SHARE,
  };
}

/** The height that the feet have above the highest thing here. */
const heightOver = ({ topAt, groundAt }: GlideWorld, x: number, z: number, y: number) =>
  y - Math.max(topAt(x, z), groundAt(x, z));

/**
 * True over a free place with room for the figure all the way down. The tests stand at the same
 * heights in every step, so a column that was clear stays clear while the figure sinks.
 */
function isClear(world: GlideWorld, x: number, z: number, y: number): boolean {
  if (!world.canStand(x, z)) return false;
  const ground = world.groundAt(x, z);
  const top = Math.min(y - ground, TALLEST);
  for (let height = 0; height < top + WIDE_SAMPLE; height += WIDE_SAMPLE) {
    if (world.touches(x, ground + MIDDLE + height, z, WIDE_BALL)) return false;
  }
  return true;
}

/** True when it can glide and sink here: high above everything, or over a free place. */
const canSink = (world: GlideWorld, x: number, z: number, y: number) =>
  heightOver(world, x, z, y) > FREE_HEIGHT || isClear(world, x, z, y);

/**
 * Ahead and down. A step to a closed place, up a kerb or out of the area is not taken: then it
 * sinks straight. Undefined where it cannot sink either.
 */
function glide(chute: Chute, forward: number, world: GlideWorld): Chute | undefined {
  const push = clamp(forward, 1);
  const way = (GLIDE + push * (push > 0 ? FASTER : SLOWER)) * STEP;
  let x = chute.x + way * Math.sin(chute.heading);
  let z = chute.z + way * Math.cos(chute.heading);
  const goes =
    world.inside(x, z) && world.groundAt(x, z) <= chute.y && canSink(world, x, z, chute.y);
  if (!goes) ({ x, z } = chute);
  if (!goes && !canSink(world, x, z, chute.y)) return undefined;
  const y = Math.max(world.groundAt(x, z), chute.y - SINK * STEP);
  return { ...chute, x, y, z, target: undefined };
}

/**
 * The nearest free place that it reaches on a straight way at this height, so that it never has to
 * rise. It looks ahead first. The way does not leave the area.
 */
function freeWay({ x, y, z, heading }: Chute, world: GlideWorld): Spot | undefined {
  const home = world.inside(x, z);
  let ways = Array.from({ length: WAYS }, (_, i) => {
    const angle = heading + (2 * Math.PI * i) / WAYS;
    return { x: Math.sin(angle), z: Math.cos(angle) };
  });
  for (let far = WIDE_SAMPLE; far <= LANDING_RANGE; far += WIDE_SAMPLE) {
    const at = (way: Spot) => ({ x: x + way.x * far, z: z + way.z * far });
    ways = ways.filter((way) => {
      const place = at(way);
      if (home && !world.inside(place.x, place.z)) return false;
      return !world.touches(place.x, y + MIDDLE, place.z, WIDE_BALL);
    });
    const way = ways.find((one) => isClear(world, at(one).x, at(one).z, y));
    if (way) return at(way);
  }
  return undefined;
}

/** One step towards a free place, slowly down to just above the roofs, never up. */
function driftDown(chute: Chute, world: GlideWorld): Chute {
  const { x, y, z } = chute;
  let { target } = chute;
  // Somebody can step onto the place, and a house can show only when the figure is near.
  const isGood = (place: Spot) =>
    Math.hypot(place.x - x, place.z - z) > THERE && world.canStand(place.x, place.z);
  if (target ? !isGood(target) : chute.steps % LOOK_AGAIN === 1) target = freeWay(chute, world);
  if (!target) return { ...chute, target };
  const gap = Math.hypot(target.x - x, target.z - z);
  const share = Math.min(1, (DRIFT * STEP) / gap);
  const nx = x + (target.x - x) * share;
  const nz = z + (target.z - z) * share;
  // Near the roofs it sinks as slowly as the way is long, so it sinks until it is off them.
  const room = Math.max(0, heightOver(world, x, z, y) - DRIFT_GAP);
  const lower = y - Math.min(DRIFT_SINK, (room * DRIFT) / gap) * STEP;
  const height = [lower, y].find((h) => !world.touches(nx, h + MIDDLE, nz, BALL));
  if (height === undefined) return { ...chute, target: undefined };
  const course = Math.atan2(target.x - x, target.z - z);
  return { ...face(chute, course), x: nx, y: height, z: nz, target };
}

/** One fixed step of the steered parachute (REQ-071, CR-15); `landed` once the figure stands. */
export function steerChute(
  chute: Chute,
  { strafe, forward, yaw }: ChuteInput,
  world: GlideWorld,
): { chute: Chute; landed: boolean } {
  const now = { ...chute, steps: chute.steps + 1 };
  if (now.steps >= LONGEST_STEPS) return setDown(now, world);
  const next = glide(face(now, yaw - clamp(strafe, 1) * SWING), forward, world);
  if (!next) return { chute: driftDown(now, world), landed: false };
  return { chute: next, landed: next.y <= world.groundAt(next.x, next.z) };
}
