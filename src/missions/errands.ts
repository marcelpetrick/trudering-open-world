// SPDX-License-Identifier: GPL-3.0-or-later
// The errands and the task of a pedestrian (REQ-050): what to do, and at which real place.
import type { Rng } from "../npc/rng";
import type { Place, PlaceKind, Spot } from "./places";
import type { StreetRoute, Streets } from "./streets";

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
/** The way to school is one way, and the area has only two schools about 2.5 km apart. */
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

export interface Errands {
  /** The errands with a place in reach. */
  readonly offered: readonly ErrandId[];
  /** The errands without one; the game leaves them out. */
  readonly missing: readonly ErrandId[];
  /** Picks a place with the seeded random numbers; undefined for a missing errand. */
  choose(id: ErrandId, rng: Rng): Errand | undefined;
}

/**
 * The errands from a start: the home of the player, or the spot where a pedestrian asks for help.
 * The street distance of a place is the length of the way from its visit point to the start.
 */
export function errandsFrom(start: Spot, places: readonly Place[], streets: Streets): Errands {
  const toStart = streets.toward(start);
  const known = places.flatMap((place) => {
    const route = toStart.from(place.visit.x, place.visit.z);
    return route ? [{ place, back: Math.round(route.metres), backSeconds: route.seconds }] : [];
  });
  const choices = (id: ErrandId) => {
    const { place: kind, reach } = ERRAND_KINDS[id];
    return known.filter(
      ({ place, back }) => place.kind === kind && back >= reach[0] && back <= reach[1],
    );
  };
  return {
    offered: ERRAND_IDS.filter((id) => choices(id).length > 0),
    missing: ERRAND_IDS.filter((id) => choices(id).length === 0),
    choose(id, rng) {
      const found = choices(id);
      const choice = found[rng.int(found.length)];
      if (!choice) return undefined;
      const { place, back, backSeconds } = choice;
      const { text, andBack } = ERRAND_KINDS[id];
      // Every lane works in both directions, so a way back means that there is a way out.
      const out = streets.toward(place.visit).from(start.x, start.z) as StreetRoute;
      return {
        id,
        text: text(place.name),
        place,
        start: { x: start.x, z: start.z },
        checkpoints: [
          { name: place.name, x: place.visit.x, z: place.visit.z },
          ...(andBack ? [{ name: "Home", x: start.x, z: start.z }] : []),
        ],
        streetMetres: Math.round(out.metres) + (andBack ? back : 0),
        limitSeconds: out.seconds + (andBack ? backSeconds : 0),
      };
    },
  };
}
