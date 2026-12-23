// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What a heavy vehicle loses when it rolls over a post or a car (REQ-058, A-58). All other things
 * break by the rules of REQ-059 (src/street/breakRules.ts).
 */
import { BREAK_KMH } from "../street/posts";
import type { CrushKind } from "./collision";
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
