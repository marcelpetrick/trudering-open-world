// SPDX-License-Identifier: GPL-3.0-or-later
// The model of any vehicle at once, also of one that the game loads late.
import { buildBicycle } from "../../../src/car/bicycle";
import { buildBus } from "../../../src/car/bus";
import type { VehicleId } from "../../../src/car/spec";
import { allSteps, type VehicleModel } from "../../../src/car/vehicleModel";
import { createVehicleModel } from "../../../src/car/vehicles";

export function createAnyVehicle(id: VehicleId): VehicleModel {
  if (id === "bus") return allSteps(buildBus());
  return id === "bicycle" ? allSteps(buildBicycle()) : createVehicleModel(id);
}
