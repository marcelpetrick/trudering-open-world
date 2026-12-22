// SPDX-License-Identifier: GPL-3.0-or-later
import type { Errand } from "../../../src/missions/errands";
import type { Place, PlaceKind } from "../../../src/missions/places";
import { createStreets } from "../../../src/missions/streets";
import { graphOf, lane } from "../npc/fixtures";

/** A place with its visit point at (x, z) and its building 10 m to the south. */
export function place(kind: PlaceKind, x: number, z: number, change: Partial<Place> = {}): Place {
  return {
    id: `node/${kind}/${x}/${z}`,
    kind,
    name: `${kind} ${x}`,
    x,
    z: z + 10,
    sign: { x, z: z + 8, heading: -Math.PI / 2 },
    visit: { x, z },
    ...change,
  };
}

/** One long two-way street along z = 0: lane 0 runs east at z = 1.5, lane 1 west at z = -1.5. */
export function longStreetLanes(half = 3000) {
  return graphOf([
    lane(
      [
        [-half, 1.5],
        [half, 1.5],
      ],
      30,
      [],
      { to: 0 },
    ),
    lane(
      [
        [half, -1.5],
        [-half, -1.5],
      ],
      30,
      [],
      { to: 1 },
    ),
  ]).lanes;
}

export function longStreet(half = 3000) {
  return createStreets(longStreetLanes(half));
}

/** Fetch something 300 m to the east and bring it home. */
export function breadErrand(): Errand {
  const shop = place("bakery", 300, 0);
  return {
    id: "bread",
    text: "Buy bread",
    place: shop,
    start: { x: 0, z: 0 },
    checkpoints: [
      { name: "Shop", x: 300, z: 0 },
      { name: "Home", x: 0, z: 0 },
    ],
    streetMetres: 600,
    // 48 km/h.
    limitSeconds: 45,
  };
}

/** A storage in memory with the calls that the game uses. */
export function memory(start: Record<string, string> = {}) {
  const values = new Map(Object.entries(start));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

export const blocked = (): never => {
  throw new Error("SecurityError: storage is blocked");
};
