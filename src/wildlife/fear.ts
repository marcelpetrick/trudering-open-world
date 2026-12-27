// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-092: what frightens a wild animal, from how far, and which way it runs. */
import type { Danger } from "../game/dangers";
import type { Places, Spot } from "./places";
import type { AnimalKind } from "./poses";

/** An animal runs off when something is nearer than this (m). */
const FEAR: Readonly<Record<AnimalKind, Readonly<Record<Danger["kind"], number>>>> = {
  fawn: { walker: 14, runner: 26, vehicle: 40, noise: 60 },
  wolf: { walker: 25, runner: 32, vehicle: 45, noise: 60 },
};
/** From so many metres before that on, it stands and looks. */
export const ALERT: Readonly<Record<AnimalKind, number>> = { fawn: 10, wolf: 15 };
/** A vehicle that is slower than this (m/s) stands, and frightens nobody. */
const CREEP = 0.5;

/** The directions that are tried, and the metres between two places on the way. */
const DIRECTIONS = 12;
const STRIDE = 2;
/** So far ahead (s) a danger is thought to go on as now. */
const FORESEEN = 3;
/**
 * How much the nearest moment on the way counts, against the distance at its end. In a corner an
 * animal runs past somebody only when they are already near; a wolf dares it later than a fawn.
 */
const NEAREST: Readonly<Record<AnimalKind, number>> = { fawn: 3, wolf: 8 };
/** An animal in front of a vehicle turns off by at least 60°; less counts as so many metres. */
const BESIDE = Math.cos(Math.PI / 3) + 1e-6;
const IN_FRONT = 80;

/** Asked many times in each step, and much faster than Math.hypot. */
const length = (x: number, z: number) => Math.sqrt(x * x + z * z);

export const isFeared = ({ kind, vx, vz }: Danger): boolean =>
  kind !== "vehicle" || Math.hypot(vx, vz) > CREEP;

/** What is farther than this from a herd does not matter to it (m). */
const NEAR = 150;
export const nearTo = ({ x, z }: Spot, dangers: readonly Danger[]): Danger[] =>
  dangers.filter((one) => Math.abs(one.x - x) < NEAR && Math.abs(one.z - z) < NEAR);

export interface Threat {
  readonly danger: Danger;
  readonly distance: number;
  /** Metres until the animal runs off; 0 or less: it runs. */
  readonly gap: number;
}

/** What frightens one of these animals the most. */
export function threatTo(
  kind: AnimalKind,
  spots: readonly Spot[],
  dangers: readonly Danger[],
): Threat | undefined {
  let worst: Threat | undefined;
  for (const danger of dangers) {
    for (const spot of spots) {
      const distance = length(spot.x - danger.x, spot.z - danger.z);
      const gap = distance - FEAR[kind][danger.kind];
      if (gap < (worst?.gap ?? Infinity)) worst = { danger, distance, gap };
    }
  }
  return worst;
}

/** The animal is in front of the vehicle, and this direction leads along its way. */
function runsAlong(from: Spot, heading: number, { kind, x, z, vx, vz }: Danger): boolean {
  if (kind !== "vehicle" || (from.x - x) * vx + (from.z - z) * vz <= 0) return false;
  return Math.sin(heading) * vx + Math.cos(heading) * vz > BESIDE * Math.hypot(vx, vz);
}

export interface Way {
  readonly heading: number;
  readonly metres: number;
}

/**
 * The best of 12 ways through the wood: long, far from all dangers at its end, and never near to one
 * on the way. The first direction is `from` straight away from `first`, turned by `turn` (rad).
 */
export function wayOut(
  { has }: Places,
  from: Spot & { readonly kind: AnimalKind },
  { metres, speed, turn }: { metres: number; speed: number; turn: number },
  first: Spot,
  dangers: readonly Danger[],
): Way {
  let best = { heading: 0, metres: 0, score: -Infinity };
  const away = Math.atan2(from.x - first.x, from.z - first.z) + turn;
  for (let i = 0; i < DIRECTIONS; i++) {
    const heading = away + (2 * Math.PI * i) / DIRECTIONS;
    const [dx, dz] = [Math.sin(heading), Math.cos(heading)];
    let [free, nearest, end] = [0, Infinity, 0];
    for (let way = STRIDE; way <= metres; way += STRIDE) {
      const [x, z] = [from.x + way * dx, from.z + way * dz];
      if (!has(x, z)) break;
      const seconds = Math.min(way / speed, FORESEEN);
      end = Infinity;
      for (const danger of dangers) {
        const [ox, oz] = [danger.x + danger.vx * seconds, danger.z + danger.vz * seconds];
        end = Math.min(end, length(x - ox, z - oz));
      }
      nearest = Math.min(nearest, end);
      free = way;
    }
    if (free === 0) continue;
    const along = dangers.some((danger) => runsAlong(from, heading, danger));
    const score = end + NEAREST[from.kind] * nearest - (along ? IN_FRONT : 0);
    if (score > best.score) best = { heading, metres: free, score };
  }
  return best;
}
