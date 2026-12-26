// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where the arrest scene takes place (REQ-061): beside the vehicle the player got caught in, or where
 * they stand, and where an officer has room to walk.
 */
import type { CarPose } from "../car/session";
import type { VehicleSpec } from "../car/spec";
import { RADIUS } from "../game/walker";
import { exitPlacement } from "../game/mode";
import { circleOutOfBox, type Box } from "../cars/collision";
import { OFFICER_RADIUS, type ArrestSetting } from "./arrest";

/** Height of the seat (m) that the figure leaves: a step out of a car, a jump from a tank. */
export const SEAT = { car: 0.1, tank: 2.3 } as const;
/** The driver sits this far to the left of the middle (m). */
const DRIVER = 0.35;

export function arrestSetting({
  walker,
  vehicle,
  cars,
  free,
}: {
  readonly walker: ArrestSetting["figure"];
  /** The vehicle that the player drove, or undefined on foot. */
  readonly vehicle: { readonly car: CarPose; readonly spec: VehicleSpec } | undefined;
  /** The police cars, the nearest first. */
  readonly cars: ArrestSetting["cars"];
  readonly free: ArrestSetting["free"];
}): ArrestSetting | undefined {
  if (!vehicle) {
    const { x, z, heading } = walker;
    return { figure: { x, z, heading }, cars, free };
  }
  const { car, spec } = vehicle;
  const spot = exitPlacement(car, RADIUS, (x, z) => free(x, z, RADIUS - OFFICER_RADIUS), spec);
  if (!spot) return undefined;
  return {
    figure: { ...spot, heading: Math.atan2(spot.x - car.x, spot.z - car.z) },
    from: {
      x: car.x + DRIVER * Math.cos(car.heading),
      z: car.z - DRIVER * Math.sin(car.heading),
      height: spec.tracks ? SEAT.tank : SEAT.car,
    },
    cars,
    free,
  };
}

/** `standable` knows the walls and trees, `boxes` lists all vehicles. */
export function arrestRoom(
  standable: (x: number, z: number, radius: number) => boolean,
  boxes: () => readonly Box[],
) {
  let around: readonly Box[] = [];
  return {
    /** Call it once per step before the scene asks. */
    refresh(): void {
      around = boxes();
    },
    free: (x: number, z: number, margin: number): boolean => {
      const radius = OFFICER_RADIUS + margin;
      return standable(x, z, radius) && around.every((box) => !circleOutOfBox(x, z, radius, box));
    },
  };
}
