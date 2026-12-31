// SPDX-License-Identifier: GPL-3.0-or-later
/** The chosen vehicle (REQ-058): the stored choice, and when the player may change it. Pure. */
import type { CarState } from "../car/physics";
import { vehicleSpec, type VehicleSpec } from "../car/spec";
import { boxContact, type Box } from "../cars/collision";
import { distanceToCar, exitPlacement, type CarPose } from "./mode";
import type { Point } from "./collision";

export const VEHICLE_STORAGE_KEY = "trudering-open-world.vehicle";
/** A vehicle slower than this (m/s) stands. */
const STANDING = 0.5;

export interface VehicleChoice {
  readonly current: VehicleSpec;
  /** Changes the vehicle and stores it for the next visit. */
  set(id: string): void;
}

/** The storage comes from a getter, because reading window.localStorage itself can throw. */
export function createVehicleChoice(
  storage: () => Pick<Storage, "getItem" | "setItem">,
): VehicleChoice {
  const read = () => {
    try {
      return storage().getItem(VEHICLE_STORAGE_KEY);
    } catch {
      return null;
    }
  };
  let current = vehicleSpec(read());
  return {
    get current() {
      return current;
    },
    set(id) {
      current = vehicleSpec(id);
      try {
        storage().setItem(VEHICLE_STORAGE_KEY, current.id);
      } catch {
        // Blocked or full storage: the choice holds until the page closes.
      }
    },
  };
}

export interface Surroundings {
  readonly wrecked: boolean;
  /** True where a wall or another thing that the vehicle cannot break leaves no room for it. */
  readonly blocked: (spec: VehicleSpec) => boolean;
  /** Traffic and the police car. */
  readonly others: readonly Box[];
  /** False where the player on foot has no free place beside the vehicle. */
  readonly walkerFits: (spec: VehicleSpec) => boolean;
}

/**
 * Where the player on foot stands next to a new vehicle: where they are, or beside it when it is
 * so big that it would stand on them, or farther away than `reach` (m). Undefined when every side
 * is blocked.
 */
export function stepAside(
  walker: Point,
  car: CarPose,
  spec: VehicleSpec,
  radius: number,
  isFree: (x: number, z: number) => boolean,
  reach = Infinity,
): Point | undefined {
  const away = distanceToCar(walker, car, spec);
  if (away >= radius && away <= reach) return walker;
  return exitPlacement(car, radius, isFree, spec);
}

/** Why the vehicle cannot change; the vehicle menu has the words (REQ-084). */
export type VehicleProblem = "wreck" | "moving" | "police" | "impounded" | "notLoaded";
/** At once, or when it has loaded and a place is found; undefined when it has changed. */
export type VehicleAnswer = VehicleProblem | undefined | Promise<VehicleProblem | undefined>;

/**
 * Why the vehicle cannot be changed to `next` where it stands now; undefined when it can. "crowded" is
 * no refusal: without room it comes to a free place near by (parking.ts).
 */
export function swapProblem(
  car: Pick<CarState, "x" | "z" | "heading" | "speed">,
  next: VehicleSpec,
  { wrecked, blocked, others, walkerFits }: Surroundings,
): VehicleProblem | "crowded" | undefined {
  if (wrecked) return "wreck";
  if (Math.abs(car.speed) >= STANDING) return "moving";
  const box = { ...car, halfLength: next.length / 2, halfWidth: next.width / 2 };
  const crowded =
    blocked(next) || others.some((other) => boxContact(box, other)) || !walkerFits(next);
  return crowded ? "crowded" : undefined;
}
