// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Proportions of the four original low-poly NPC body shapes, in metres. Each car faces +z;
 * the cabin spans from `cabinRear` to `cabinFront` at the belt line and is pulled in to
 * `roofRear` and `roofFront` at the roof.
 */
export interface CarShape {
  readonly name: string;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  /** Kerb weight with a driver, in kg (REQ-068). */
  readonly mass: number;
  /** Top of the lower body (the belt line). */
  readonly belt: number;
  readonly cabinRear: number;
  readonly cabinFront: number;
  readonly roofRear: number;
  readonly roofFront: number;
}

export const CAR_SHAPES: readonly [CarShape, ...CarShape[]] = [
  {
    name: "hatchback",
    length: 3.9,
    width: 1.72,
    height: 1.46,
    mass: 1200,
    belt: 0.82,
    cabinRear: -1.8,
    cabinFront: 0.55,
    roofRear: -1.65,
    roofFront: -0.1,
  },
  {
    name: "saloon",
    length: 4.5,
    width: 1.78,
    height: 1.42,
    mass: 1500,
    belt: 0.8,
    cabinRear: -1.35,
    cabinFront: 0.85,
    roofRear: -0.95,
    roofFront: 0.3,
  },
  {
    name: "estate",
    length: 4.6,
    width: 1.8,
    height: 1.5,
    mass: 1550,
    belt: 0.82,
    cabinRear: -2.15,
    cabinFront: 0.8,
    roofRear: -2.1,
    roofFront: 0.2,
  },
  {
    name: "van",
    length: 4.9,
    width: 1.9,
    height: 1.98,
    mass: 1950,
    belt: 0.95,
    cabinRear: -2.4,
    cabinFront: 1.3,
    roofRear: -2.4,
    roofFront: 0.85,
  },
];

/** Common paint colours (sRGB hex): white, silver, greys, black, blues, red, green, beige. */
export const PAINTS: readonly number[] = [
  0xf1f1ee, 0xb9bdc1, 0x7d8288, 0x3f4247, 0x1c1d20, 0x2d5a96, 0x8fb1d4, 0xa3302b, 0x3c6a49,
  0xc9b68e, 0xd8b23a,
];
