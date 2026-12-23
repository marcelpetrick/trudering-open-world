// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What a heavy vehicle loses when it rolls over a post or a car (REQ-058, A-58). All other things
 * break by the rules of REQ-059 (src/street/breakRules.ts).
 */
import { breakLimit } from "../street/breakRules";
import { BREAK_KMH } from "../street/posts";
import type { Breaks } from "./breakThrough";
import type { CollisionResult, CrushKind } from "./collision";
import { CAR_STEP_SECONDS, type CarInput } from "./physics";
import type { VehicleSpec } from "./spec";

/** Mass in kg that the vehicle has to push down or along for each kind of thing. */
export const CRUSH_MASS: Readonly<Record<CrushKind, number>> = {
  post: 80,
  parked: 1300,
};

/** The share of its speed that a vehicle keeps: it shares its momentum with the thing. */
export function keepRolling(kind: CrushKind, { mass }: Pick<VehicleSpec, "mass">): number {
  return mass / (mass + CRUSH_MASS[kind]);
}

/** Speed in m/s of the crash that flattens a car and shakes the ground, however slow the tank is. */
export const WEIGHT_PUSH = 12;

/**
 * The impact speed in m/s that a thing under the vehicle feels: its weight breaks everything also
 * at walking speed, so a post falls at once and does not only bend.
 */
export function crushPush(kind: CrushKind, speed: number): number {
  return Math.max(speed, kind === "post" ? BREAK_KMH / 3.6 : WEIGHT_PUSH);
}

/** The tank presses this long (s) at full throttle against a thing before it gives way (A-58). */
export const PUSH_SECONDS = 1.5;

/** What the tank presses against, and for how long. */
export interface Push {
  readonly obstacle: object;
  readonly seconds: number;
}

/** The push after one step at `contact`: it goes on only against the same thing at full throttle. */
export function stepPush(
  push: Push | undefined,
  { obstacle }: Pick<CollisionResult, "obstacle">,
  { throttle }: Pick<CarInput, "throttle">,
  { crushes }: Pick<VehicleSpec, "crushes">,
): Push | undefined {
  if (!crushes || !obstacle || Math.abs(throttle) < 1) return undefined;
  const seconds = push?.obstacle === obstacle ? push.seconds : 0;
  return { obstacle, seconds: seconds + CAR_STEP_SECONDS };
}

/**
 * The rules of REQ-059, but what the tank has pushed long enough feels just the speed that breaks a
 * big tree. So it tips over slowly. A house holds all the same.
 */
export function withPush(
  breaks: Breaks | undefined,
  push: Push | undefined,
  { mass }: Pick<VehicleSpec, "mass">,
): Breaks | undefined {
  if (!breaks || !push || push.seconds < PUSH_SECONDS) return breaks;
  const least = breakLimit("bigTree", mass) / 3.6;
  return (obstacle, contact, car, earlier, vehicle) => {
    const impactSpeed = Math.max(contact.impactSpeed, least * earlier);
    const pushed = obstacle === push.obstacle ? { ...contact, impactSpeed } : contact;
    return breaks(obstacle, pushed, car, earlier, vehicle);
  };
}
