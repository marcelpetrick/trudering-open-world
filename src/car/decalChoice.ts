// SPDX-License-Identifier: GPL-3.0-or-later
/** The decal of each vehicle (REQ-083): the kinds and the stored choice. Pure. */
import type { VehicleId } from "./spec";

/** The stored choice holds the id, so an id must never change. */
export const DECAL_IDS = ["none", "stripes", "hearts", "number"] as const;
export type DecalId = (typeof DECAL_IDS)[number];

/** Each vehicle has a value of its own: this key, a dot and the id of the vehicle. */
export const DECAL_STORAGE_KEY = "trudering-open-world.decal";

const decalOf = (id: string | null): DecalId => DECAL_IDS.find((one) => one === id) ?? "none";
const keyOf = (vehicle: VehicleId) => `${DECAL_STORAGE_KEY}.${vehicle}`;

export interface DecalChoice {
  of(vehicle: VehicleId): DecalId;
  /** Changes the decal of this vehicle and stores it for the next visit. */
  set(vehicle: VehicleId, id: string): void;
}

/** The storage comes from a getter, because reading window.localStorage itself can throw. */
export function createDecalChoice(
  storage: () => Pick<Storage, "getItem" | "setItem">,
): DecalChoice {
  const chosen = new Map<VehicleId, DecalId>();
  const read = (vehicle: VehicleId) => {
    try {
      return decalOf(storage().getItem(keyOf(vehicle)));
    } catch {
      return "none";
    }
  };
  return {
    of: (vehicle) => chosen.get(vehicle) ?? read(vehicle),
    set(vehicle, id) {
      const decal = decalOf(id);
      chosen.set(vehicle, decal);
      try {
        storage().setItem(keyOf(vehicle), decal);
      } catch {
        // Blocked or full storage: the decal holds until the page closes.
      }
    },
  };
}
