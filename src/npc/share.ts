// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: how the players share the traffic and the people of the city. Players who are near each other
 * are one party. The limits are those of one city, and each party gets the same part of them. Pure.
 */
import type { Player } from "../players/player";

/** Whom the city names in its answers: who drove, who honked, who took the car. */
export type Who = Pick<Player, "id">;

interface XZ {
  readonly x: number;
  readonly z: number;
}

/** From this distance (m) on two players have a crowd of their own: twice the ring of 180 m. */
export const APART = 360;

const between = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

/** How far (m) the nearest of these places is; Infinity without one. */
export function awayFrom(places: readonly XZ[], at: XZ): number {
  let least = Infinity;
  for (const place of places) least = Math.min(least, between(place, at));
  return least;
}

/** The nearest of these places, the first one of two that are as near. */
export function nearestOf<T extends XZ>(places: readonly T[], at: XZ): T | undefined {
  let best: T | undefined;
  let least = Infinity;
  for (const place of places) {
    const away = between(place, at);
    if (away >= least) continue;
    best = place;
    least = away;
  }
  return best;
}

/** Those who are near each other, also through somebody between them. */
export function partiesOf<T extends XZ>(players: readonly T[]): T[][] {
  const parties: T[][] = [];
  for (const player of players) {
    const joins = parties.filter((party) => awayFrom(party, player) <= APART);
    for (const party of joins) parties.splice(parties.indexOf(party), 1);
    parties.push([...joins.flat(), player]);
  }
  return parties;
}

/** What is around a player of a party now, and how much their streets hold. */
export interface Around {
  readonly own: number;
  readonly holds: number;
}

/**
 * How much may be around this player of a party that has `limit` together. Each of the others keeps what
 * they have, and room for an equal share as far as their streets hold it.
 */
export function roomFor(limit: number, party: readonly Around[], at: number): number {
  const share = Math.floor(limit / party.length);
  let room = limit;
  party.forEach(({ own, holds }, i) => {
    if (i !== at) room -= Math.max(own, Math.min(share, holds));
  });
  return room;
}
