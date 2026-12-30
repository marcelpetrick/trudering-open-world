// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Builds the vehicles that the player has not chosen yet, a small step at a time, so that a new
 * choice does not stop the picture (REQ-058, REQ-073).
 */
import type { VehicleId } from "./spec";
import type { VehicleModel } from "./vehicleModel";

type Build = (id: VehicleId) => Generator<undefined, VehicleModel>;

/** `finished` gets each model once, when its last step is done. */
export function createBuildAhead(
  waiting: readonly VehicleId[],
  build: Build,
  finished: (model: VehicleModel) => void,
) {
  const queue = [...waiting];
  const started = new Map<VehicleId, ReturnType<Build>>();
  const models = new Map<VehicleId, VehicleModel>();

  /** Does the next step of a vehicle; returns the model with the last one. */
  function advance(id: VehicleId): VehicleModel | undefined {
    const steps = started.get(id) ?? build(id);
    started.set(id, steps);
    const step = steps.next();
    if (!step.done) return undefined;
    models.set(id, step.value);
    finished(step.value);
    return step.value;
  }

  return {
    /** Another vehicle to build: its code has come (REQ-073). */
    add(id: VehicleId): void {
      queue.push(id);
    },
    /** A model that was built elsewhere (lateVehicles.ts), in place of one that has gone. */
    put(id: VehicleId, model: VehicleModel): void {
      models.set(id, model);
    },
    /** One step of the next vehicle; nothing once all are built. */
    step(): void {
      while (queue[0] && models.has(queue[0])) queue.shift();
      if (queue[0]) advance(queue[0]);
    },
    /** The model of a vehicle; what is still missing of it is built now. */
    take(id: VehicleId): VehicleModel {
      let model = models.get(id);
      while (!model) model = advance(id);
      return model;
    },
  };
}
