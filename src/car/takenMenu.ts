// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: a red car, a buggy or a school bus that the player has taken from the traffic. It is a second
 * model of the same kind beside the one of the menu, so it has all that this one has: dents, doors, the
 * guests of the bus. To build it takes too long for the moment of the taking, so one of each kind waits
 * ready (REQ-073).
 */
import { Mesh, type MeshBasicMaterial } from "three";
import type { RideSound } from "../audio/rideSound";
import { BUGGY, BUS, RED_CAR } from "../cars/carShapes";
import { idly } from "../guard/later";
import { allAtOnce, type Steps } from "../guard/steps";
import type { TakenCar } from "./taken";
import { specOfType } from "./takenSpecs";
import type { VehicleModel } from "./vehicleModel";
import { buildHatchback } from "./startVehicles";

type Build = () => Steps<VehicleModel>;

/** Frees what the model alone has. The picture that its paint reflects is that of all vehicles. */
function free({ root }: VehicleModel) {
  root.removeFromParent();
  root.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const { geometry, material } = part as Mesh;
    geometry.dispose();
    for (const one of [material].flat()) {
      // The cracks and the scratches of its damage.
      (one as Partial<MeshBasicMaterial>).map?.dispose();
      one.dispose();
    }
  });
}

export interface TakenMenuOptions {
  readonly page: Parameters<typeof idly>[0];
  /** Plays the doors and the air brake of a bus. */
  readonly sound: (sound: RideSound) => void;
}

export function createTakenMenu({ page, sound }: TakenMenuOptions) {
  const builds = new Map<number, Build>([[RED_CAR, buildHatchback]]);
  /** A model of each kind that nobody has driven yet. */
  const spare = new Map<number, VehicleModel>();
  /** Builds the one that waits, in small steps; it is still that of this file. */
  function* prepare(type: number): Steps<VehicleModel> {
    const known = spare.get(type);
    if (known) return known;
    const model = yield* (builds.get(type) as Build)();
    spare.set(type, model);
    return model;
  }
  return {
    prepare,
    /**
     * The code of the buggy and of the bus is not in that of the start. Call it before one of the type
     * can be taken.
     */
    async load(type: number): Promise<void> {
      if (type === BUGGY) builds.set(BUGGY, (await import("./buggy")).buildBuggy);
      if (type !== BUS) return;
      const { buildBusRide } = await import("./busRide");
      builds.set(BUS, () => buildBusRide(sound));
    },
    /** The vehicle for the player; undefined for a type that is none of the menu. */
    make({ type, colour }: TakenCar): VehicleModel | undefined {
      const build = builds.get(type as number);
      if (!build) return undefined;
      const model = spare.get(type as number) ?? allAtOnce(build());
      spare.delete(type as number);
      model.paint(colour);
      // The next one of its kind waits before the player can leave this one for it.
      void idly(page, prepare(type as number));
      const taken = { ...model, spec: specOfType(type) };
      return Object.assign(taken, {
        dispose() {
          free(taken);
        },
      });
    },
  };
}
export type TakenMenu = ReturnType<typeof createTakenMenu>;
