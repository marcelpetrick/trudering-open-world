// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where the arrest scene takes place (REQ-061): beside the vehicle the player got caught in, or where
 * they stand, and where an officer has room to walk.
 */
import type { CarPose } from "../car/session";
import type { VehicleSpec } from "../car/spec";
import { RADIUS } from "../game/walker";
import { exitPlacement } from "../game/mode";
import { circleOutOfBox, nearestOnBox, type Box } from "../cars/collision";
import { OFFICER_RADIUS, SCENE, type ArrestSetting, type Outside } from "./arrest";
import type { Spot } from "./footpath";

/** Height of the seat (m) that the figure leaves: a step out of a car, a jump from a tank. */
export const SEAT = { car: 0.1, tank: 2.3 } as const;
/** The driver sits this far to the left of the middle (m). */
const DRIVER = 0.35;
/** Where a figure lands beside the officer who pulls it, as angles from the way out of the hull. */
const LANDINGS = [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, 0];

/** The place beside an officer at the hull where the figure lands (REQ-095). */
function pulledTo(
  { at }: Outside,
  car: CarPose,
  { length, width }: VehicleSpec,
  isFree: (x: number, z: number) => boolean,
): Spot | undefined {
  const hull = { ...car, halfLength: length / 2, halfWidth: width / 2 };
  const near = nearestOnBox(hull, at.x, at.z);
  const away = Math.atan2(at.x - near.x, at.z - near.z);
  return LANDINGS.map((turn) => ({
    x: at.x + SCENE.reach * Math.sin(away + turn),
    z: at.z + SCENE.reach * Math.cos(away + turn),
  })).find(({ x, z }) => isFree(x, z));
}

export function arrestSetting({
  walker,
  vehicle,
  cars,
  free,
  reaches = () => true,
  outside,
}: {
  readonly walker: ArrestSetting["figure"];
  /** The vehicle that the player drove, or undefined on foot. */
  readonly vehicle: { readonly car: CarPose; readonly spec: VehicleSpec } | undefined;
  /** The police cars, the nearest first. */
  readonly cars: ArrestSetting["cars"];
  readonly free: ArrestSetting["free"];
  /** CR-09: false where a fence stands between the vehicle and a place. */
  readonly reaches?: (x: number, z: number) => boolean;
  /** An officer who is on foot already. */
  readonly outside?: Outside | undefined;
}): ArrestSetting | undefined {
  const rest = { cars, free, ...(outside && { outside }) };
  if (!vehicle) {
    const { x, z, heading } = walker;
    return { figure: { x, z, heading }, ...rest };
  }
  const { car, spec } = vehicle;
  const isFree = (x: number, z: number) => free(x, z, RADIUS - OFFICER_RADIUS) && reaches(x, z);
  const beside = outside?.pulls ? pulledTo(outside, car, spec, isFree) : undefined;
  const spot = beside ?? exitPlacement(car, RADIUS, isFree, spec);
  if (!spot) return undefined;
  return {
    figure: { ...spot, heading: Math.atan2(spot.x - car.x, spot.z - car.z) },
    from: {
      x: car.x + DRIVER * Math.cos(car.heading),
      z: car.z - DRIVER * Math.sin(car.heading),
      height: spec.tracks ? SEAT.tank : SEAT.car,
    },
    ...rest,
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
