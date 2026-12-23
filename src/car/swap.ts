// SPDX-License-Identifier: GPL-3.0-or-later
/** The vehicle menu changes the vehicle where it stands (REQ-058): what that means around it. */
import type { Box } from "../npc/collision";
import { breakUnder, type Breaks } from "./breakThrough";
import { rolledOver, type CarCollisionGrid } from "./collision";
import { FULL_HEALTH, type DamageState } from "./damage";
import type { CarEvent, CarSession } from "./session";
import type { VehicleSpec } from "./spec";

/** Everything beside the car grid that a new vehicle must not stand on. */
export function inTheWay({
  traffic,
  thrown = [],
  police,
  blanket,
}: {
  readonly traffic: readonly Box[];
  /** Cars that were thrown or pressed flat; `low` is false while one flies over the others. */
  readonly thrown?: readonly (Box & { readonly low: boolean })[] | undefined;
  readonly police?: Box | undefined;
  /** The blanket of a picnic. */
  readonly blanket?: Box | undefined;
}): Box[] {
  const alone = [police, blanket].filter((box) => box !== undefined);
  return [...traffic, ...thrown.filter(({ low }) => low), ...alone];
}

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
