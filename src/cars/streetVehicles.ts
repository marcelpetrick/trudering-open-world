// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-103: what the traffic needs to know of each type beside its shape: where its wheels are. */
import { bus } from "../car/busSpec";
import { buggy, redHatchback, type VehicleSpec } from "../car/spec";
import { CAR_DESIGNS, type CarDesign } from "./carDesigns";

/** The radius of the wheels, and the axles in metres ahead of the middle. */
export type Gear = Pick<CarDesign, "wheel" | "front" | "rear">;

/** The specs of RED_CAR, BUGGY and BUS, in this order. */
export const MENU_SPECS: readonly VehicleSpec[] = [redHatchback, buggy, bus];

/** One for each entry of ALL_SHAPES. */
export const GEARS: readonly Gear[] = [
  ...CAR_DESIGNS.map(({ wheel, front, rear }) => ({ wheel, front, rear })),
  ...MENU_SPECS.map(({ wheelRadius, wheelBase, rearAxleOffset }) => ({
    ...{ wheel: wheelRadius, front: wheelBase - rearAxleOffset, rear: -rearAxleOffset },
  })),
];
