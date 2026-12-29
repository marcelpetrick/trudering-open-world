// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-105: what the start code knows of the garage. The rest loads after the first picture. */
import type { CarPose } from "../../car/session";
import type { VehicleModel } from "../../car/vehicleModel";
import type { CarBox } from "../../cars/collision";

interface Spot {
  readonly x: number;
  readonly z: number;
}

/**
 * The door of the garage. Without a place the player of the one-player game asks, who must be on foot
 * and free; with a place anybody asks who stands there.
 */
export interface GarageDesk {
  /** E opens the door now. */
  offers(from?: Spot): boolean;
  /** Opens it; false when it does nothing here. The first press of all counts. */
  press(from?: Spot): boolean;
  /**
   * What the page says to the player at the door, and while the tank waits, "" elsewhere. While an
   * `errand` waits for the key E, that key is not for the garage.
   */
  hint(touch: boolean, errand?: boolean): string;
}

/** What the garage needs of the city, and what the city gets of it. */
export interface GarageHost {
  /** Something solid for vehicles and people, until the result runs (src/street/breakables.ts). */
  readonly stand: (box: CarBox) => () => void;
  /** The tank stands in the street from now on (src/game/takeCar.ts). */
  readonly arrive: (vehicle: VehicleModel, pose: CarPose) => void;
  /** Undefined until the garage has loaded, and after its last error. */
  desk: GarageDesk | undefined;
  /** The place of the glass of its lamp, for the light of the night. */
  lamp: { readonly x: number; readonly y: number; readonly z: number } | undefined;
}
