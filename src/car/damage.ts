// SPDX-License-Identifier: GPL-3.0-or-later
/** Health of the player's car and the crash rules (owner 2026-12-15). */
import type { CrashContact, CrashKind } from "./collision";

/** Health points (percent) a crash costs, by what the car hit. */
export const CRASH_COST: Readonly<Record<CrashKind, number>> = { tree: 10, building: 10, car: 5 };
/** Slower impacts (m/s into the obstacle) are touches and cost nothing. */
export const MIN_IMPACT_SPEED = 2;
/** Time away from the same obstacle (s) before a further contact counts as a new crash. */
export const REARM_SECONDS = 0.5;
/** Avoid an extra tick from roundoff when adding 30 steps of 1/60 s. */
const TIME_TOLERANCE = 1e-9;

type ContactKey = object | CrashKind;

export interface DamageState {
  /** Whole percent from 100 (new) to 0 (explodes). Integers keep the 10 % and 5 % steps exact. */
  readonly health: number;
  /** Seconds since the last contact with each recently struck obstacle. */
  readonly contacts: ReadonlyMap<ContactKey, number>;
}

/** A crash that cost health: the contact, what it cost and the health after it. */
export interface CrashEvent extends CrashContact {
  readonly cost: number;
  readonly health: number;
}

export const FULL_HEALTH: DamageState = { health: 100, contacts: new Map() };

/**
 * One tick of static contact damage. Scraping the same obstacle counts once. Other obstacles
 * can cause their own crashes during that contact. Pass a stable key per obstacle.
 */
export function stepDamage(
  state: DamageState,
  contact: CrashContact | undefined,
  dt: number,
  key: ContactKey | undefined = contact?.kind,
): { state: DamageState; crash?: CrashEvent } {
  const contacts = new Map<ContactKey, number>();
  for (const [obstacle, elapsed] of state.contacts) {
    const age = obstacle === key ? 0 : elapsed + dt;
    if (age < REARM_SECONDS - TIME_TOLERANCE) contacts.set(obstacle, age);
  }
  const aged = { ...state, contacts };
  if (!contact || key === undefined || contacts.has(key)) return { state: aged };
  const result = recordCrash(aged, contact);
  if (result.crash) contacts.set(key, 0);
  return result;
}

/** Apply a single contact event already debounced by its producer, such as traffic. */
export function recordCrash(
  state: DamageState,
  contact: CrashContact,
): { state: DamageState; crash?: CrashEvent } {
  if (contact.impactSpeed < MIN_IMPACT_SPEED) return { state };
  const cost = CRASH_COST[contact.kind];
  const health = Math.max(0, state.health - cost);
  return { state: { ...state, health }, crash: { ...contact, cost, health } };
}
