// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The ten slots of the police cars (REQ-061) for all who do not drive them: the body of a car, the parked
 * one of a speed check, and the cars of other players. squad.ts, which drives them, loads beside the
 * world (REQ-073). Pure.
 */
import type { PolicePose } from "./drive";
import { POLICE } from "./rules";
import { HALF_LENGTH, HALF_WIDTH, HEIGHT } from "./space";

/** The body of a police car, for whoever must not drive or walk through it. */
export const bodyOf = ({ x, z, heading, speed }: PolicePose) => ({
  x,
  z,
  heading,
  speed,
  halfLength: HALF_LENGTH,
  halfWidth: HALF_WIDTH,
  height: HEIGHT,
});

/** The slot of the patrol car of a speed check (REQ-094): the last one to be called. */
export const PARKED_SLOT = POLICE.most - 1;

/** The police cars to draw: those of the chase, and the parked one until its place drives. */
export function withParked(
  places: readonly (PolicePose | undefined)[],
  parked: PolicePose | undefined,
): readonly (PolicePose | undefined)[] {
  if (!parked) return places;
  return Array.from(
    { length: POLICE.most },
    (_, slot) => places[slot] ?? (slot === PARKED_SLOT ? parked : undefined),
  );
}

/**
 * REQ-104: the police cars of the city that belong to the cases of other players. The ten slots are
 * those of the city, so a slot has a car of one case at most.
 */
export interface Others {
  /** Their cars, and one that is parked at a speed check, before anybody moves in this step. */
  readonly cars: readonly PolicePose[];
  /** One of them has this slot now. */
  readonly taken: (slot: number) => boolean;
  /** So many cars this case may have. */
  readonly share: number;
  /** The slot where this case begins to look for an empty one: each case has another one. */
  readonly first: number;
  /** While this player is the worse of two, at least so many cars come after them; 0 for no such rule. */
  readonly least: number;
}
