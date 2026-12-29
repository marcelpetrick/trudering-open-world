// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-098: which car F takes, which of the left cars go, and who sees it. Pure; takeCar.ts brings
 * the rules into the game.
 */
import type { Box } from "../cars/collision";
import { distanceToCar, ENTER_DISTANCE } from "./mode";

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** So many cars that the player has left stay, besides the present one. */
export const MOST_LEFT = 2;
/** One more goes only when it is out of view and farther away than this (m). */
export const LEFT_GOES = 80;
/** An officer sees the player take a car from so far (m), with no house in between. */
export const OFFICER_SEES = 40;
/** The step (m) in which the line to an officer is looked through. */
const LOOK_STEP = 0.5;

/** From a place on foot to the body of a car (m). */
export const gapTo = (from: Spot, box: Box): number =>
  distanceToCar(from, box, { length: 2 * box.halfLength, width: 2 * box.halfWidth });

/**
 * The nearest car within the reach of F. `own` is the distance to the player's vehicle when F gets
 * them in there: at the same distance it comes first.
 */
export function nearestCar<Car extends { readonly box: Box }>(
  from: Spot,
  cars: readonly Car[],
  own: number | undefined,
): Car | undefined {
  let [best, nearest] = [undefined as Car | undefined, ENTER_DISTANCE];
  for (const car of cars) {
    const gap = gapTo(from, car.box);
    if (gap > nearest || (best && gap === nearest)) continue;
    [best, nearest] = [car, gap];
  }
  return best && (own === undefined || nearest < own) ? best : undefined;
}

/** The oldest of the left cars that are too many, once nobody would miss them. */
export function carsToGo<Car extends { readonly box: Box }>(
  left: readonly Car[],
  player: Spot,
  canSee: (x: number, z: number) => boolean,
): readonly Car[] {
  return left
    .slice(0, Math.max(0, left.length - MOST_LEFT))
    .filter(
      ({ box: { x, z } }) => Math.hypot(x - player.x, z - player.z) > LEFT_GOES && !canSee(x, z),
    );
}

/** True when somebody at `from` sees what happens at `to`. */
export function sees(from: Spot, to: Spot, inHouse: (x: number, z: number) => boolean): boolean {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const way = Math.hypot(dx, dz);
  if (way > OFFICER_SEES) return false;
  const steps = Math.ceil(way / LOOK_STEP);
  for (let step = 1; step < steps; step++)
    if (inHouse(from.x + (dx * step) / steps, from.z + (dz * step) / steps)) return false;
  return true;
}
