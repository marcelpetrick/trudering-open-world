// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: what frightens the crows: moving cars, the low airplane, a running player, people who
 * jump aside, and the two cats when they come very close. Pure.
 */
import { onFoot, type PlayerPlace } from "../game/playerPlace";
import type { Around, Scare } from "./flock";
import { onSportsGround, type Pitch, type Spot } from "./pitches";

/** Everybody around, once per frame. */
export interface Neighbours {
  readonly player: PlayerPlace;
  /** All cars, also the one of the player. */
  readonly cars: readonly (Spot & { readonly speed: number })[];
  readonly plane: (Spot & { readonly y: number }) | undefined;
  readonly people: readonly (Spot & { readonly busy: boolean })[];
  readonly cats: readonly (Spot | undefined)[];
}

/** They flee when it is nearer than this (m); the second value counts with full trust. */
const RADIUS = { car: 14, plane: 25, runner: [5, 3], person: 5, cat: [1.5, 0.8] } as const;
/** A car slower than this stands, and a player faster than this runs (m/s). */
const ROLLS = 1;
const RUNS = 2.5;
/** What is farther than this from the pitches scares nobody (m). */
const REACH = 70;

const between = ([shy, tame]: readonly [number, number], trust: number) =>
  shy + (tame - shy) * trust;

export function aroundCrows(
  { player, cars, plane, people, cats }: Neighbours,
  trust: number,
  pitches: readonly Pitch[],
  groundAt: (x: number, z: number) => number,
): Around {
  const walks = onFoot(player);
  const scares: Scare[] = plane
    ? [{ x: plane.x, y: plane.y, z: plane.z, radius: RADIUS.plane }]
    : [];
  const add = ({ x, z }: Spot, radius: number) => {
    if (onSportsGround(pitches, x, z, REACH)) scares.push({ x, y: groundAt(x, z), z, radius });
  };
  for (const car of cars) if (Math.abs(car.speed) > ROLLS) add(car, RADIUS.car);
  for (const person of people) if (person.busy) add(person, RADIUS.person);
  for (const cat of cats) if (cat) add(cat, between(RADIUS.cat, trust));
  if (walks && player.speed > RUNS) add(player, between(RADIUS.runner, trust));
  return { player: walks ? player : undefined, scares };
}
