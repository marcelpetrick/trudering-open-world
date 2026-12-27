// SPDX-License-Identifier: GPL-3.0-or-later
// How large the marks on the big map are, and how marks that lie close together stay apart
// (REQ-063). Everything here depends only on the scale, so no mark moves while the map is dragged.
import type { WorldBounds } from "../game/worldArea";
import type { Spot } from "./network";

/**
 * Below this scale (CSS pixels per metre) a phone shows the whole town: there the marks shrink with
 * the map, or they would cover its streets. The least size keeps their letters readable.
 */
export const CROWDED = 0.1;
const SMALLEST = 0.7;
/** From there up to this scale the marks have their base size. */
const BASE_SCALE = 0.25;
/** They grow by this share each time the scale doubles, up to the largest factor. */
const GROWTH = 0.15;
const LARGEST = 1.3;

/** The size of the marks at a scale, as a factor of their base size. */
export function markFactor(scale: number): number {
  if (scale < CROWDED) return Math.max(scale / CROWDED, SMALLEST);
  return Math.min(Math.max(1 + GROWTH * Math.log2(scale / BASE_SCALE), 1), LARGEST);
}

/** The marks stop here also when a crowd still pushes. */
const ROUNDS = 60;
/** Marks at the very same place part in directions this far apart (rad). */
const TURN = 2.4;

/**
 * How far each mark moves from its true place, in pixels: two marks closer than `apart` push each
 * other away by the same distance, but not over the edge of the world, where the map ends. The order
 * of the list decides, so the result is always the same.
 */
export function spreadMarks(
  spots: readonly Spot[],
  scale: number,
  apart: number,
  { xMin, xMax, zMin, zMax }: WorldBounds,
): (readonly [dx: number, dy: number])[] {
  const shifts = spots.map((): [number, number] => [0, 0]);
  const all = spots.map((spot, index) => ({ spot, shift: shifts[index] as [number, number] }));
  /** Moves two marks apart; false when there is room. */
  const part = (one: (typeof all)[number], other: (typeof all)[number], index: number) => {
    const x = (other.spot.x - one.spot.x) * scale + other.shift[0] - one.shift[0];
    const y = (other.spot.z - one.spot.z) * scale + other.shift[1] - one.shift[1];
    const gap = Math.hypot(x, y);
    if (gap >= apart) return false;
    const push = (apart - gap) / 2;
    const [dx, dy] =
      gap > 0 ? [x / gap, y / gap] : [Math.cos(TURN * index), Math.sin(TURN * index)];
    one.shift[0] -= push * dx;
    one.shift[1] -= push * dy;
    other.shift[0] += push * dx;
    other.shift[1] += push * dy;
    return true;
  };
  /** The shift that keeps half a mark free at both edges; a true place is always good. */
  const inside = (shift: number, place: number, low: number, high: number) => {
    const least = Math.min((low - place) * scale + apart / 2, 0);
    const most = Math.max((high - place) * scale - apart / 2, 0);
    return Math.min(Math.max(shift, least), most);
  };
  for (let round = 0, pushed = true; pushed && round < ROUNDS; round++) {
    pushed = false;
    all.forEach((one, k) => {
      all.slice(k + 1).forEach((other, step) => {
        if (part(one, other, k + 1 + step)) pushed = true;
      });
    });
    for (const { spot, shift } of all) {
      shift[0] = inside(shift[0], spot.x, xMin, xMax);
      shift[1] = inside(shift[1], spot.z, zMin, zMax);
    }
  }
  return shifts;
}

/**
 * The marks that show at a scale: one closer than `apart` pixels to a mark before it, or to one of
 * the `taken` places, is left out until the map is closer. So each mark that shows is at its true
 * place.
 */
export function thinOut<T extends Spot>(
  spots: readonly T[],
  scale: number,
  apart: number,
  taken: readonly Spot[] = [],
): T[] {
  const shown: T[] = [];
  for (const spot of spots) {
    const isFree = ({ x, z }: Spot) => Math.hypot(x - spot.x, z - spot.z) * scale >= apart;
    if (taken.every(isFree) && shown.every(isFree)) shown.push(spot);
  }
  return shown;
}

/** A mark goes to a new place in about this time (s), and stops this near to it (pixels). */
const GLIDE = 0.06;
const THERE = 0.25;

/** The place of a mark after some seconds on its way, on one axis. */
export function follow(shown: number, wanted: number, seconds: number): number {
  const rest = (wanted - shown) * Math.exp(-seconds / GLIDE);
  return Math.abs(rest) < THERE ? wanted : wanted - rest;
}
