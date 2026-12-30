// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Makes the models of the red car, the buggy and the tank at once (REQ-058), for late parts such as
 * ownModels.ts. The code of the start must not import this file: it would have the buggy and the tank
 * then (REQ-073). The start has startVehicles.ts, and the vehicle menu lateVehicles.ts.
 */
import { buildBuggy } from "./buggy";
import type { RideId, VehicleId } from "./spec";
import { buildHatchback } from "./startVehicles";
import { buildTank } from "./tankModel";
import { allSteps, type VehicleModel } from "./vehicleModel";

const BUILDERS: Readonly<
  Record<Exclude<VehicleId, RideId>, () => Generator<undefined, VehicleModel>>
> = {
  hatchback: buildHatchback,
  buggy: buildBuggy,
  tank: buildTank,
};

export type EarlyVehicleId = keyof typeof BUILDERS;
export const EARLY_VEHICLES = Object.keys(BUILDERS) as readonly EarlyVehicleId[];

/** Makes a vehicle in steps of a few milliseconds each. */
export function buildVehicle(id: VehicleId): Generator<undefined, VehicleModel> {
  // The bus and the bicycle need more than their model (busRide.ts, bicycleRide.ts).
  if (!(id in BUILDERS)) throw new Error(`The vehicle "${id}" has not loaded`);
  return BUILDERS[id as EarlyVehicleId]();
}

export const createVehicleModel = (id: VehicleId): VehicleModel => allSteps(buildVehicle(id));
