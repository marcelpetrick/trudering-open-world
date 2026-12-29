// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-098: the cars of the street that the player drives. For now each one is the red car in the
 * paint of the taken one.
 */
import { redHatchback, type VehicleSpec } from "./spec";
import type { VehicleModel } from "./vehicleModel";
import { createVehicleModel } from "./vehicles";

/** The place in the list of src/cars/carShapes.ts, or a police car. */
export type TakenType = number | "police";

/** A car of the street that the player drives. */
export interface TakenCar {
  readonly type: TakenType;
  /** Its paint in the traffic, sRGB hex. */
  readonly colour: number;
  /** The seed of its number plate, as in the traffic. */
  readonly plate?: number;
  /** 0 to 100, from the damage that it had. */
  readonly health: number;
}

/** A spec of its own, so that the red car of the menu is another vehicle. */
const RED: VehicleSpec = { ...redHatchback };

// Every type has the same numbers until the cars have their own.
export const takenSpec: (type: TakenType) => VehicleSpec = () => RED;

/** The drawn car, with the same life as the models of vehicles.ts. */
export function createTakenModel({ type, colour }: TakenCar): VehicleModel {
  const model = createVehicleModel("hatchback");
  model.paint(colour);
  return { ...model, spec: takenSpec(type) };
}
