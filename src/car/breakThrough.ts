// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: the car drives on through an obstacle that gives way. The break is decided inside the
 * step, at the contact, so a second fence right behind the first one breaks too: the crash
 * events of the damage model come at most once a second (A-12).
 */
import {
  standsOn,
  type CarCollisionGrid,
  type CollisionResult,
  type CrashContact,
  type VehicleBody,
} from "./collision";
import { WEIGHT_PUSH } from "./crush";
import type { CarState } from "./physics";
import type { VehicleSpec } from "./spec";

/** What an obstacle that gave way does to the car. */
export interface GaveWay {
  /** Share of its speed that the car keeps. */
  readonly keep: number;
  /** The speed (m/s) of a hit at a house wall that costs the car as much. */
  readonly impact: number;
}

/**
 * Breaks an obstacle of the grid and takes it out of the grid, or returns undefined when it
 * holds. `car` is the car at the contact with its speed before it. `earlier` is the share of its
 * speed that obstacles before this one left it in the same step. `vehicle` is what drives.
 */
export type Breaks = (
  obstacle: object,
  contact: CrashContact,
  car: CarState,
  earlier: number,
  vehicle: Hitting,
) => GaveWay | undefined;

/** What a break needs to know of the vehicle (REQ-058). */
export type Hitting = Pick<VehicleSpec, "mass" | "width">;

export interface Broken {
  readonly obstacle: object;
  /** The contact with the speed that counts for the damage. */
  readonly contact: CrashContact;
}

/** Most obstacles that give way in one step; the next one stops the car for that step. */
export const MAX_BREAKS = 6;

/**
 * One move of the car (see collideCar) through everything that gives way. A post falls by its own
 * rule (REQ-041) after the step, so what stands right behind it is found by a move `without` it.
 */
export function driveThrough(
  move: (previous: CarState, proposed: CarState, without?: object) => CollisionResult,
  previous: CarState,
  proposal: CarState,
  vehicle: Hitting,
  breaks?: Breaks,
): { result: CollisionResult; broken: Broken[] } {
  const broken: Broken[] = [];
  let kept = 1;
  for (;;) {
    const slowed = (car: CarState) => (kept === 1 ? car : { ...car, speed: car.speed * kept });
    const result = move(slowed(previous), slowed(proposal));
    if (!result.contact || !breaks || broken.length === MAX_BREAKS) return { result, broken };
    const hit =
      result.contact.kind === "post"
        ? move(slowed(previous), slowed(proposal), result.obstacle)
        : result;
    if (!hit.contact) return { result, broken };
    const { car, contact, obstacle } = hit;
    const before = { ...car, speed: proposal.speed * kept };
    const gave = breaks(obstacle, contact, before, kept, vehicle);
    if (!gave) return { result, broken };
    broken.push({ obstacle, contact: { ...contact, impactSpeed: gave.impact } });
    kept *= gave.keep;
  }
}

/**
 * REQ-058: a tank that was put on a hedge or a tree (the vehicle menu, a stored tank at the start)
 * breaks it with its weight. A house holds. A long fence needs more than one opening.
 */
export function breakUnder(
  grid: CarCollisionGrid,
  car: CarState,
  spec: VehicleBody & Hitting,
  breaks: Breaks,
): void {
  const normal = [-Math.sin(car.heading), -Math.cos(car.heading)] as const;
  const contact = { kind: "fence", normal, impactSpeed: WEIGHT_PUSH } as const;
  let gave: boolean;
  do {
    gave = false;
    for (const { obstacle, point } of standsOn(grid, car, spec))
      if (breaks(obstacle, { ...contact, point }, car, 1, spec)) gave = true;
  } while (gave);
}
