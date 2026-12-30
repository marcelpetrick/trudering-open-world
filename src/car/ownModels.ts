// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: vehicles for more than one player. The garage (change.ts) has one model of each kind, for
 * the player who chooses in the menu. Here each owner gets a model of their own, so two red cars exist
 * at once, and no wheel, spring, dent or paint of one is that of the other. Nothing here reads or
 * stores what the player has chosen. It loads with the mode that needs it.
 */
import type { Group, Object3D } from "three";
import type { Play } from "../game/play";
import { allAtOnce } from "../guard/steps";
import { colourOf, type CarColour, type ColourId } from "../missions/paint";
import { markMovers } from "../shadows";
import { newCarSession, type CarPose } from "./session";
import type { VehicleModel } from "./vehicleModel";
import { buildVehicle, type EarlyVehicleId } from "./vehicles";

export interface OwnModelsOptions {
  /** The vehicles of the players are in it. */
  readonly group: Group;
  /** Builds the shaders of a model that is not in the scene yet, and answers when they are there. */
  readonly compile: (root: Object3D) => Promise<unknown>;
  readonly heightAt: (x: number, z: number) => number;
}

export function createOwnModels({ group, compile, heightAt }: OwnModelsOptions) {
  const models = new Map<string, VehicleModel>();

  return {
    /**
     * The vehicle of this player (`owner` is their number), whole and painted, at a place. The answer
     * is what `createPlay` takes. The next call for the same owner and kind takes the same model.
     */
    async make(
      owner: number,
      id: EarlyVehicleId,
      colour: ColourId,
      pose: CarPose,
    ): Promise<Required<Pick<Play, "vehicle" | "session" | "keeps">>> {
      const name = `${owner} ${id}`;
      let vehicle = models.get(name);
      if (!vehicle) {
        vehicle = allAtOnce(buildVehicle(id));
        models.set(name, vehicle);
        markMovers(vehicle.root);
        await compile(vehicle.root);
      }
      const session = newCarSession(pose);
      vehicle.repair();
      vehicle.paint((colourOf(colour) as CarColour).hex);
      vehicle.place(session.car, heightAt, 0);
      vehicle.seat(false);
      group.add(vehicle.root);
      return { vehicle, session, keeps: vehicle };
    },
  };
}
export type OwnModels = ReturnType<typeof createOwnModels>;
