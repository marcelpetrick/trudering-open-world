// SPDX-License-Identifier: GPL-3.0-or-later
/** Free repair while R is held (REQ-030, owner 2026-12-16): 10 % health per second. */
import type { Mode } from "../game/mode";
import { restoreWear, type DamageState } from "./damage";

/** Health points per second while R is held. */
export const REPAIR_PER_SECOND = 10;
/** On foot, the player repairs within this distance (m) of the car, like getting in. */
export const REPAIR_REACH = 3;
/** Avoid losing a point to roundoff when adding 6 steps of 1/60 s. */
const TOLERANCE = 1e-9;

export interface RepairStep {
  readonly damage: DamageState;
  /** Held time not yet turned into a whole point, in points (0 to 1). */
  readonly carry: number;
  /** Whole health points given back in this step. */
  readonly restored: number;
  /** restored as a share of the health that was missing before the step (0 to 1). */
  readonly fraction: number;
}

/** True when R repairs: in the car, or on foot within REPAIR_REACH; never a burnt wreck. */
export function canRepair(mode: Mode, distanceToCar: number, wreck: boolean): boolean {
  if (wreck) return false;
  if (mode === "car") return true;
  return mode === "walk" && distanceToCar <= REPAIR_REACH;
}

/** One step of dt seconds; held is true while R is down and canRepair holds. */
export function stepRepair(
  damage: DamageState,
  carry: number,
  dt: number,
  held: boolean,
): RepairStep {
  const missing = 100 - damage.health;
  if (!held) return { damage, carry: 0, restored: 0, fraction: 0 };
  if (missing <= 0) {
    return damage.wear
      ? { damage: { ...damage, wear: undefined }, carry: 0, restored: 0, fraction: 1 }
      : { damage, carry: 0, restored: 0, fraction: 0 };
  }
  const total = carry + dt * REPAIR_PER_SECOND;
  const points = Math.floor(total + TOLERANCE);
  const restored = Math.min(points, missing);
  const health = damage.health + restored;
  return {
    damage:
      restored > 0
        ? {
            ...damage,
            health,
            ...(damage.wear && { wear: restoreWear(damage.wear, restored / missing) }),
          }
        : damage,
    carry: health >= 100 ? 0 : Math.max(0, total - points),
    restored,
    fraction: restored / missing,
  };
}
