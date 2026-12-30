// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-070: what frightens the crows: moving cars, the low airplane, a running player, people who
 * jump aside, and the two cats when they come very close. Pure.
 */
import { onFoot, type PlayerPlace } from "../game/playerPlace";
import type { Around, Scare } from "./flock";
import { onSportsGround, type Pitch, type Spot } from "./pitches";
import { pitchDistance } from "./yard";

/** Everybody around, once per frame. */
export interface Neighbours {
  readonly players: readonly PlayerPlace[];
  /** All cars, also the one of the player. */
  readonly cars: readonly (Spot & { readonly speed: number })[];
  readonly planes: readonly (Spot & { readonly y: number })[];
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
  { players, cars, planes, people, cats }: Neighbours,
  trust: number,
  pitches: readonly Pitch[],
  groundAt: (x: number, z: number) => number,
): Around {
  const walkers = players.filter(onFoot);
  const scares: Scare[] = planes.map(({ x, y, z }) => ({ x, y, z, radius: RADIUS.plane }));
  const add = ({ x, z }: Spot, radius: number) => {
    if (onSportsGround(pitches, x, z, REACH)) scares.push({ x, y: groundAt(x, z), z, radius });
  };
  for (const car of cars) if (Math.abs(car.speed) > ROLLS) add(car, RADIUS.car);
  for (const person of people) if (person.busy) add(person, RADIUS.person);
  for (const cat of cats) if (cat) add(cat, between(RADIUS.cat, trust));
  for (const walker of walkers) if (walker.speed > RUNS) add(walker, between(RADIUS.runner, trust));
  // They look at the walker who is nearest to them, and trust and follow that one (REQ-104).
  const gap = (walker: Spot) => pitchDistance(pitches, walker);
  const [player] = walkers.sort((a, b) => gap(a) - gap(b));
  return { player, scares };
}
