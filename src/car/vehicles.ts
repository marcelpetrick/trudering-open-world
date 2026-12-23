// SPDX-License-Identifier: GPL-3.0-or-later
/** Makes the model of the chosen vehicle (REQ-058). The red car keeps its own code in model.ts. */
import { createBuggyModel } from "./buggy";
import {
  createCarModel,
  dentCarModel,
  groundCarModel,
  repairCarModel,
  restoreCarModel,
  setCarBurn,
  setCarPaint,
  syncCarDamage,
  updateCarModel,
} from "./model";
import type { VehicleId } from "./spec";
import { createTankModel } from "./tank";
import type { VehicleModel } from "./vehicleModel";

function createHatchback(): VehicleModel {
  const car = createCarModel();
  return {
    spec: car.spec,
    root: car.root,
    motion: car.motion,
    wear: car.wear,
    panelsComeOff: true,
    place(state, groundAt, dt) {
      updateCarModel(car, state, dt);
      // Each tyre stands on the road, kerb or ground under it.
      groundCarModel(car, groundAt, dt);
    },
    showDamage: (damage, dt, separation) => syncCarDamage(car, damage, dt, separation),
    dent: (pose, crash) => void dentCarModel(car, pose, crash),
    restore: (share) => restoreCarModel(car, share),
    repair: () => repairCarModel(car),
    burn: () => setCarBurn(car, 1),
    paint: (hex) => setCarPaint(car, hex),
    seat(driver) {
      car.damageRig.driver.visible = driver;
    },
  };
}

const MAKERS: Readonly<Record<VehicleId, () => VehicleModel>> = {
  hatchback: createHatchback,
  buggy: createBuggyModel,
  tank: createTankModel,
};

export const createVehicleModel = (id: VehicleId): VehicleModel => MAKERS[id]();
