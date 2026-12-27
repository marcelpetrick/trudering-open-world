// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-092: where the fawns and the wolves live in one visit of the game. All homes come from the seed
 * of the visit and lie in the whole map from the start, so no animal appears because the player comes.
 */
import type { Collider } from "../game/collision";
import { createRng, mixSeed, type Rng } from "../rng";
import { woodBetween, type Places, type Spot } from "./places";
import type { AnimalKind } from "./poses";

export interface Home extends Spot {
  readonly kind: AnimalKind;
  /** One place for each animal of the herd; the first one is the home itself. */
  readonly spots: readonly Spot[];
}

/** So many animals of a kind are awake, and so drawn, at most. */
export const MOST: Readonly<Record<AnimalKind, number>> = { fawn: 24, wolf: 2 };

/** Random places that are tried for all homes of a kind. */
const TRIES = 4000;
/** Homes of a kind, and the metres between two of them. */
const FAWNS = { homes: 90, apart: 85 };
/** A wolf is at home at `there` of its homes; `fawns` are the metres to the next fawns. */
const WOLVES = { homes: 5, apart: 400, there: 0.5, fawns: 60 };
/** The share of herds with one fawn, and with one or two. */
const ALONE = 0.3;
const PAIR = 0.75;
/** From a home to the next trunk, and from the place of another animal of the herd (m). */
const ROOM = 1.5;
export const ELBOW = 0.6;
/** From the home to the others of the herd, and between two of them (m). */
const BESIDE = [2, 4] as const;
const GAP = 1.5;
const BESIDE_TRIES = 12;

const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const allFar = (spot: Spot, others: readonly Spot[], least: number) =>
  others.every((other) => apart(spot, other) >= least);

type Room = Pick<Collider, "clearance">;
const isFree = ({ clearance }: Room, { x, z }: Spot, room: number) => clearance(x, z, room) >= room;

/** Up to `count` random places of the wood that are clear of trunks and pass the test. */
function pick(
  { places, room, rng }: { places: Places; room: Room; rng: Rng },
  count: number,
  fits: (spot: Spot, found: readonly Spot[]) => boolean,
): Spot[] {
  const found: Spot[] = [];
  for (let i = 0; i < TRIES && found.length < count; i++) {
    const spot = places.at(rng.int(places.count));
    if (fits(spot, found) && isFree(room, spot, ROOM)) found.push(spot);
  }
  return found;
}

/** The homes of one visit: the fawns first, then the wolves. */
export function makeHomes(places: Places, seed: number, room: Room): readonly Home[] {
  const ofFawns = { places, room, rng: createRng(mixSeed(seed, 31)) };
  const ofWolves = { places, room, rng: createRng(mixSeed(seed, 32)) };
  const { rng } = ofFawns;

  function herdAt(home: Spot): Home {
    const dice = rng.next();
    const size = dice < ALONE ? 1 : dice < PAIR ? 2 : 3;
    const spots = [home];
    for (let i = 0; i < BESIDE_TRIES && spots.length < size; i++) {
      const [angle, away] = [rng.range(0, 2 * Math.PI), rng.range(...BESIDE)];
      const spot = { x: home.x + away * Math.sin(angle), z: home.z + away * Math.cos(angle) };
      const good = woodBetween(places, home, spot) && allFar(spot, spots, GAP);
      if (good && isFree(room, spot, ELBOW)) spots.push(spot);
    }
    return { ...home, kind: "fawn", spots };
  }

  const fawns = pick(ofFawns, FAWNS.homes, (spot, found) => allFar(spot, found, FAWNS.apart));
  const wolves = pick(
    ofWolves,
    WOLVES.homes,
    (spot, found) => allFar(spot, found, WOLVES.apart) && allFar(spot, fawns, WOLVES.fawns),
  ).filter(() => ofWolves.rng.next() < WOLVES.there);
  return [
    ...fawns.map(herdAt),
    ...wolves.map((home): Home => ({ ...home, kind: "wolf", spots: [home] })),
  ];
}

/**
 * The seed of a visit: a new one each time. `?seed=7` in the address sets it, and a browser that a
 * test drives has 1.
 */
export function visitSeed(search: string, driven: boolean, random: () => number): number {
  const wanted = new URLSearchParams(search).get("seed") ?? "";
  if (/^\d+$/.test(wanted)) return Number(wanted);
  return driven ? 1 : Math.floor(random() * 2 ** 32);
}
