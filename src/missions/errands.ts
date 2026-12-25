// SPDX-License-Identifier: GPL-3.0-or-later
// The errands and the task of a pedestrian (REQ-050): what to do, and at which real place.
import type { Rng } from "../npc/rng";
import type { Place, PlaceKind, Spot } from "./places";
import type { StreetField, StreetRoute, Streets } from "./streets";

export const ERRAND_IDS = ["bread", "groceries", "medicine", "school"] as const;
export type ErrandId = (typeof ERRAND_IDS)[number];

interface ErrandKind {
  /** Not a workshop: its visit point can lie on a lane, where a walker is in the way of the cars. */
  readonly place: Exclude<PlaceKind, "car_repair">;
  readonly text: (name: string) => string;
  /** The errand ends at the start; the task of a pedestrian ends at the place. */
  readonly andBack: boolean;
  /** The nearest and the farthest place, in metres along the streets. */
  readonly reach: readonly [min: number, max: number];
}

const SHOP_REACH = [200, 1500] as const;
/** The way to school is one way, and the area has only three schools about 2.5 km apart. */
const SCHOOL_REACH = [100, 3000] as const;

const ERRAND_KINDS: Readonly<Record<ErrandId, ErrandKind>> = {
  bread: {
    place: "bakery",
    text: (name) => `Buy bread at ${name} and bring it home.`,
    andBack: true,
    reach: SHOP_REACH,
  },
  groceries: {
    place: "supermarket",
    text: (name) => `Buy groceries at ${name} and bring them home.`,
    andBack: true,
    reach: SHOP_REACH,
  },
  medicine: {
    place: "pharmacy",
    text: (name) => `Fetch medicine from ${name} and bring it home.`,
    andBack: true,
    reach: SHOP_REACH,
  },
  school: {
    place: "school",
    text: (name) => `Take a forgotten lunch box to ${name}.`,
    andBack: false,
    reach: SCHOOL_REACH,
  },
};

export interface Checkpoint extends Spot {
  readonly name: string;
}

export interface Errand {
  readonly id: ErrandId;
  readonly text: string;
  readonly place: Place;
  /** The errand can be accepted only here. */
  readonly start: Spot;
  /** In this order; the last one ends the errand. */
  readonly checkpoints: readonly Checkpoint[];
  /** The whole way over the streets in metres, for the target time. */
  readonly streetMetres: number;
  /** The seconds for that way at the speed limits, for the target time of the car. */
  readonly limitSeconds: number;
}

/** A place that was picked for an errand, with the way between it and the start. */
export interface Choice {
  readonly id: ErrandId;
  readonly place: Place;
  /** From the place to the start, or from the start to the place when the errand ends there. */
  readonly way: StreetRoute;
}

export interface Errands {
  /** The errands with a place in reach. */
  readonly offered: readonly ErrandId[];
  /** The errands without one; the game leaves them out. */
  readonly missing: readonly ErrandId[];
  /** Picks a place with the seeded random numbers; undefined for a missing errand. */
  pick(id: ErrandId, rng: Rng): Choice | undefined;
  /** The errand to the picked place. It asks `streets` for the way to that place. */
  errandTo(choice: Choice): Errand;
  /** Both in one go. */
  choose(id: ErrandId, rng: Rng): Errand | undefined;
}

/**
 * The errands from a start: the home of the player, or the spot where a pedestrian asks for help.
 * The street distance of a shop is the length of the way from its visit point to the start. An
 * errand that ends at the place counts the way there, so that one search per place is enough for
 * every start (REQ-073).
 */
export function errandsFrom(start: Spot, places: readonly Place[], streets: Streets): Errands {
  let toStart: StreetField | undefined;
  const wayBack = ({ x, z }: Spot) => (toStart ??= streets.toward(start)).from(x, z);
  const wayOut = (place: Place) => streets.toward(place.visit).from(start.x, start.z);

  const choices = new Map(
    ERRAND_IDS.map((id) => {
      const { place: kind, reach, andBack } = ERRAND_KINDS[id];
      const found = places.flatMap((place): Choice[] => {
        if (place.kind !== kind) return [];
        const way = andBack ? wayBack(place.visit) : wayOut(place);
        const metres = way ? Math.round(way.metres) : Infinity;
        return way && metres >= reach[0] && metres <= reach[1] ? [{ id, place, way }] : [];
      });
      return [id, found] as const;
    }),
  );
  const inReach = (id: ErrandId) => choices.get(id) as readonly Choice[];

  function pick(id: ErrandId, rng: Rng): Choice | undefined {
    const found = inReach(id);
    return found[rng.int(found.length)];
  }

  function errandTo({ id, place, way }: Choice): Errand {
    const { text, andBack } = ERRAND_KINDS[id];
    // Every lane works in both directions, so a way back means that there is a way out.
    const out = andBack ? (wayOut(place) as StreetRoute) : way;
    return {
      id,
      text: text(place.name),
      place,
      start: { x: start.x, z: start.z },
      checkpoints: [
        { name: place.name, x: place.visit.x, z: place.visit.z },
        ...(andBack ? [{ name: "Home", x: start.x, z: start.z }] : []),
      ],
      streetMetres: Math.round(out.metres) + (andBack ? Math.round(way.metres) : 0),
      limitSeconds: out.seconds + (andBack ? way.seconds : 0),
    };
  }

  return {
    offered: ERRAND_IDS.filter((id) => inReach(id).length > 0),
    missing: ERRAND_IDS.filter((id) => inReach(id).length === 0),
    pick,
    errandTo,
    choose(id, rng) {
      const choice = pick(id, rng);
      return choice && errandTo(choice);
    },
  };
}
