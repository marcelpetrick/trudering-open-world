// SPDX-License-Identifier: GPL-3.0-or-later
/** Makes the model of the chosen vehicle (REQ-058). The red car keeps its own code in model.ts. */
import { buildBuggy } from "./buggy";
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
import { buildTank } from "./tank";
import { allSteps, type VehicleModel } from "./vehicleModel";

// The red car is on the screen from the start, so its one step is part of the loading.
// eslint-disable-next-line require-yield
function* buildHatchback(): Generator<undefined, VehicleModel> {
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

const BUILDERS: Readonly<Record<VehicleId, () => Generator<undefined, VehicleModel>>> = {
  hatchback: buildHatchback,
  buggy: buildBuggy,
  tank: buildTank,
};

/** Makes a vehicle in steps of a few milliseconds each. */
export const buildVehicle = (id: VehicleId) => BUILDERS[id]();

export const createVehicleModel = (id: VehicleId): VehicleModel => allSteps(buildVehicle(id));
