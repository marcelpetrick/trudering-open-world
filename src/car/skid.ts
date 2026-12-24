// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-066: how much each axle slides, for the marks, the smoke and the squeal. Pure. */
import type { CarState } from "./physics";
import type { VehicleSpec } from "./spec";

/** Share 0 to 1 of a full slide at each axle. */
export interface Skid {
  readonly front: number;
  readonly rear: number;
}

/** From the grip peak on, a slide is full after so much more slip (rad). */
const FULL = 0.3;
/** Below this speed (m/s) nothing slides. */
const SLOW = 3;
const NONE: Skid = { front: 0, rear: 0 };

export function skidOf(car: CarState, spec: VehicleSpec): Skid {
  const { tyres, flight } = car;
  if (!tyres || flight || spec.tracks || Math.abs(car.speed) < SLOW) return NONE;
  const over = (slip: number, peak: number) =>
    Math.min(1, Math.max(0, (Math.abs(slip) - peak) / FULL));
  return {
    front: over(tyres.frontSlip, spec.frontPeakSlip),
    rear: tyres.rearLocked ? 1 : over(tyres.rearSlip, spec.rearPeakSlip),
  };
}

/** Where the wheels touch the ground: front left, front right, rear left, rear right. */
export function wheelSpots(
  { x, z, heading }: Pick<CarState, "x" | "z" | "heading">,
  { wheelBase, rearAxleOffset, track }: VehicleSpec,
): { x: number; z: number }[] {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return [wheelBase - rearAxleOffset, -rearAxleOffset].flatMap((ahead) =>
    [track / 2, -track / 2].map((left) => ({
      x: x + ahead * sin + left * cos,
      z: z + ahead * cos - left * sin,
    })),
  );
}
