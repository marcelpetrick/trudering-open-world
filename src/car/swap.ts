// SPDX-License-Identifier: GPL-3.0-or-later
/** The vehicle menu changes the vehicle where it stands (REQ-058): what that means around it. */
import { breakUnder, type Breaks } from "./breakThrough";
import { rolledOver, type CarCollisionGrid } from "./collision";
import { FULL_HEALTH, type DamageState } from "./damage";
import type { CarEvent, CarSession } from "./session";
import type { VehicleSpec } from "./spec";

/**
 * During a police chase the new vehicle takes over the share of the damage, so the menu is no
 * repair. Dents and bent wheels stay with the old one.
 */
export function keepDamage(session: CarSession, { health }: DamageState): CarSession {
  return { ...session, damage: { ...FULL_HEALTH, health } };
}

/** What a heavy vehicle was put on breaks or is pressed flat at once, also while nobody drives. */
export function settle(
  session: CarSession,
  grid: CarCollisionGrid,
  spec: VehicleSpec,
  breaks: Breaks,
): { session: CarSession; events: CarEvent[] } {
  if (!spec.crushes) return { session, events: [] };
  breakUnder(grid, session.car, spec, breaks);
  const flat = rolledOver(grid, session.car, spec);
  return { session, events: flat.map((thing) => ({ ...thing, type: "crush", speed: 0 })) };
}
