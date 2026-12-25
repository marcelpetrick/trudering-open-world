// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The searches of the street network that the missions keep (REQ-073, docs/tech.md B40). One search
 * takes longer than a picture, so no step of the game does a whole one: the start place and the
 * schools are searched while the world loads, and the shop of the next errand in small parts.
 */
import type { Spot } from "./places";
import type { StreetField, StreetSearches, Streets } from "./streets";

/** The shop of the running errand and that of the next one. */
const SHOPS = 2;

export interface KeptStreets extends Streets {
  /**
   * Starts a search in parts. The result goes on with it for up to so many corners, and is true
   * once `toward` knows the target.
   */
  prepare(target: Spot): (corners: number) => boolean;
}

/** Searches now from each of the `fixed` places and keeps them for good. */
export function createKeptStreets(streets: StreetSearches, fixed: readonly Spot[]): KeptStreets {
  const nameOf = ({ x, z }: Spot) => `${x},${z}`;
  const always = new Map(fixed.map((spot) => [nameOf(spot), streets.toward(spot)]));
  let shops: { readonly name: string; readonly field: StreetField }[] = [];
  const known = (name: string) =>
    always.get(name) ?? shops.find((shop) => shop.name === name)?.field;
  function keep(name: string, field: StreetField) {
    shops = [...shops, { name, field }].slice(-SHOPS);
    return field;
  }
  return {
    toward(target) {
      const name = nameOf(target);
      return known(name) ?? keep(name, streets.toward(target));
    },
    prepare(target) {
      const name = nameOf(target);
      const search = known(name) ? undefined : streets.search(target);
      return (corners) => {
        if (!search) return true;
        const field = search.run(corners);
        if (field) keep(name, field);
        return field !== undefined;
      };
    },
  };
}
