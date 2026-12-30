// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The model of the red car (REQ-058), the one vehicle whose model is in the code of the start: it
 * stands on the screen from the first picture, and it takes the place of one that does not load. The
 * others are in lateVehicles.ts (REQ-073). Its own code is in model.ts.
 */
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
import type { VehicleModel } from "./vehicleModel";

// It is on the screen from the start, so its one step is part of the loading.
// eslint-disable-next-line require-yield
export function* buildHatchback(): Generator<undefined, VehicleModel> {
  const car = createCarModel();
  const { drawing } = car;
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
      drawing.turn();
    },
    showDamage: (damage, dt, separation) => syncCarDamage(car, damage, dt, separation),
    dent(pose, crash) {
      dentCarModel(car, pose, crash);
      drawing.update();
    },
    restore(share) {
      restoreCarModel(car, share);
      drawing.update();
    },
    repair: () => repairCarModel(car),
    burn: () => setCarBurn(car, 1),
    paint(hex) {
      setCarPaint(car, hex);
      drawing.update();
    },
    seat(driver) {
      car.damageRig.driver.visible = driver;
      drawing.update();
    },
  };
}

export const START_VEHICLES = ["hatchback"] as const;

/** Makes a vehicle of the start in steps of a few milliseconds each. */
export function buildStartVehicle(id: VehicleId): Generator<undefined, VehicleModel> {
  // Who takes a late vehicle before it has loaded has a bug.
  if (id !== "hatchback") throw new Error(`The vehicle "${id}" has not loaded`);
  return buildHatchback();
}
