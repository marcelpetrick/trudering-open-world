// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The decal of each vehicle (REQ-083): the kinds and the stored choice. The red-car model in blue has
 * a finish of its own, twin white stripes, with a stored choice of its own (CR-11). Pure.
 */
import type { VehicleId } from "./spec";

/** The stored choice holds the id, so an id must never change. */
export const DECAL_IDS = ["none", "stripes", "hearts", "number"] as const;
export type DecalId = (typeof DECAL_IDS)[number];

/**
 * Each vehicle has a value of its own: this key, a dot and the id of the vehicle. That of the blue
 * red-car model has another dot and the colour at its end.
 */
export const DECAL_STORAGE_KEY = "trudering-open-world.decal";

/** The colour that has stripes at first, on this vehicle only (src/missions/paint.ts). */
export const STRIPED_COLOUR = "blue";
const STRIPED_CAR: VehicleId = "hatchback";

const decalOf = (id: string | null) => DECAL_IDS.find((one) => one === id);
const keyOf = (vehicle: VehicleId) => `${DECAL_STORAGE_KEY}.${vehicle}`;
const FINISH_KEY = `${keyOf(STRIPED_CAR)}.${STRIPED_COLOUR}`;

export interface DecalChoice {
  /** The decal in the colour of now. */
  of(vehicle: VehicleId): DecalId;
  /** Changes the decal of this vehicle and stores it for the next visit. */
  set(vehicle: VehicleId, id: string): void;
  /** True when this vehicle would show stripes in blue, for the picture of that colour. */
  finish(vehicle: VehicleId): boolean;
}

/**
 * The storage comes from a getter, because reading window.localStorage itself can throw. `colour` is
 * the id of the paint of now.
 */
export function createDecalChoice(
  storage: () => Pick<Storage, "getItem" | "setItem">,
  colour: () => string | undefined,
): DecalChoice {
  const chosen = new Map<string, DecalId>();
  const stored = (key: string) => {
    try {
      return decalOf(storage().getItem(key));
    } catch {
      return undefined;
    }
  };
  const read = (key: string) =>
    chosen.get(key) ?? stored(key) ?? (key === FINISH_KEY ? "stripes" : "none");
  const keyNow = (vehicle: VehicleId) =>
    vehicle === STRIPED_CAR && colour() === STRIPED_COLOUR ? FINISH_KEY : keyOf(vehicle);
  return {
    of: (vehicle) => read(keyNow(vehicle)),
    set(vehicle, id) {
      const decal = decalOf(id) ?? "none";
      const key = keyNow(vehicle);
      chosen.set(key, decal);
      try {
        storage().setItem(key, decal);
      } catch {
        // Blocked or full storage: the decal holds until the page closes.
      }
    },
    finish: (vehicle) => vehicle === STRIPED_CAR && read(FINISH_KEY) === "stripes",
  };
}
