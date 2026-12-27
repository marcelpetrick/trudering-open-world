// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: who saw the player break something, in a vehicle or on foot (A-88). Without anybody in
 * sight nobody speaks. Pure. REQ-088: not used by the game until the street life opens.
 */
import type { PedestrianState } from "../pedestrians";
import type { Incident } from "./incidents";
import type { XZ } from "./nearMiss";
import { ROUNDING } from "./startRules";

export interface Bystander extends XZ {
  readonly id: number;
  /** 0 faces +z, as everywhere. */
  readonly heading: number;
  readonly state: PedestrianState;
}

/** A witness sees this far (m) and this far to each side (rad). */
export const SIGHT_RANGE = 35;
export const SIGHT_ANGLE = (100 * Math.PI) / 180;
/** So many people are tested for a house in the way, the nearest first. */
export const TESTED = 8;
/** Seconds between two witnesses, and until the same one speaks again when others are there. */
export const WITNESS_GAP = 6;
export const WITNESS_REST = 20;

/** True when the place is near enough and in front of the person or beside them. */
function faces({ x, z, heading }: Bystander, place: XZ): boolean {
  const [dx, dz] = [place.x - x, place.z - z];
  const turn = Math.atan2(dx, dz) - heading;
  const aside = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
  return Math.hypot(dx, dz) <= SIGHT_RANGE && aside <= SIGHT_ANGLE;
}

/** True when no house stands between two places; looks at a point of the line each metre. */
export function openSight(from: XZ, to: XZ, inside: (x: number, z: number) => boolean): boolean {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const length = Math.hypot(dx, dz);
  for (let at = 1; at < length; at++) {
    if (inside(from.x + (dx * at) / length, from.z + (dz * at) / length)) return false;
  }
  return true;
}

export function createWitnesses() {
  /** When each of the latest witnesses was chosen. */
  const chosen = new Map<number, number>();
  let last = -Infinity;
  return {
    /**
     * Finds the witness of a break and writes them into the incident. Call it at each break: a
     * later part of the same pass can still find somebody.
     */
    find(
      incident: Incident,
      time: number,
      people: readonly Bystander[],
      inside: (x: number, z: number) => boolean,
    ): Bystander | undefined {
      const now = time + ROUNDING;
      if (incident.who !== undefined || now - last < WITNESS_GAP) return undefined;
      for (const [id, at] of chosen) if (now - at >= WITNESS_REST) chosen.delete(id);
      const distance = ({ x, z }: Bystander) => Math.hypot(x - incident.x, z - incident.z);
      const tired = ({ id }: Bystander) => Number(chosen.has(id));
      const witness = people
        .filter(({ state }) => state !== "flee" && state !== "cross")
        .filter((one) => faces(one, incident))
        .sort((a, b) => tired(a) - tired(b) || distance(a) - distance(b))
        .slice(0, TESTED)
        .find((one) => openSight(one, incident, inside));
      if (!witness) return undefined;
      last = time;
      chosen.set(witness.id, time);
      incident.who = witness.id;
      return witness;
    },
  };
}
