// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: a red car, a buggy or a school bus that the player has taken from the traffic. It is a second
 * model of the same kind beside the one of the menu, so it has all that this one has: dents, doors, the
 * guests of the bus. To build it takes too long for the moment of the taking, so one of each kind waits
 * ready (REQ-073). The bus has a guard of its own (REQ-080): after an error only this one goes, and
 * takeCar.ts puts a red car in its place.
 */
import { Mesh, type MeshBasicMaterial } from "three";
import type { RideSound } from "../audio/rideSound";
import { BUGGY, BUS, RED_CAR } from "../cars/carShapes";
import { idly } from "../guard/later";
import type { Part, PartOptions } from "../guard/parts";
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

/**
 * The name of the guard of a bus from the traffic. The others have no code of their own for guests, doors
 * and sounds, so they have none, as in the menu (lateVehicles.ts).
 */
const GUARD = "taken school bus";
/** Those that an error has taken out of the game. It keeps none of them. */
const lost = new WeakSet<VehicleModel>();
/** True for a vehicle that does nothing any more: whoever has it lets it go. */
export const isLost = (vehicle: VehicleModel): boolean => lost.has(vehicle);

export interface TakenMenuOptions {
  readonly page: Parameters<typeof idly>[0];
  /** Plays the doors and the air brake of a bus. */
  readonly sound: (sound: RideSound) => void;
  readonly part: (name: string, options: PartOptions) => Part;
}

export function createTakenMenu({ page, sound, part }: TakenMenuOptions) {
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
  /** Each bus has a part without a restart: the end of one is not that of another. */
  function guarded(bus: VehicleModel): VehicleModel {
    const own = part(GUARD, { off: () => void lost.add(wrapped) });
    const wrapped = own.wrap(bus, {});
    return wrapped;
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
      // The next one of its kind waits before the player can leave this one for it.
      void idly(page, prepare(type as number));
      const own = { ...model, spec: specOfType(type) };
      const taken = type === BUS ? guarded(own) : own;
      taken.paint(colour);
      return Object.assign(taken, {
        // Outside the guard, so that a lost one is freed too.
        dispose() {
          free(own);
        },
      });
    },
  };
}
export type TakenMenu = ReturnType<typeof createTakenMenu>;
