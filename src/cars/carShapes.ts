// SPDX-License-Identifier: GPL-3.0-or-later
import { bus } from "../car/busSpec";
import { buggy, redHatchback, type VehicleSpec } from "../car/spec";

/**
 * The body types of the traffic and parked cars (REQ-077): outline, height and mass, in metres and
 * kg. Each car faces +z; the cabin spans from `cabinRear` to `cabinFront` at the belt line and is
 * pulled in to `roofRear` and `roofFront` at the roof. The drawn form is in carDesigns.ts.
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
  /** The one paint of this type (sRGB hex); without it the car has one of PAINTS. */
  readonly paint?: number;
}

/** The types that are drawn from one mould (carMold.ts). */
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
  {
    name: "small car",
    length: 3.55,
    width: 1.64,
    height: 1.48,
    mass: 1050,
    belt: 0.86,
    cabinRear: -1.66,
    cabinFront: 0.72,
    roofRear: -1.45,
    roofFront: 0.05,
  },
  {
    name: "SUV",
    length: 4.45,
    width: 1.84,
    height: 1.65,
    mass: 1650,
    belt: 1,
    cabinRear: -2.05,
    cabinFront: 0.85,
    roofRear: -1.85,
    roofFront: 0.15,
  },
  {
    // No longer or wider than the van: a parking place has room for 4.94 m by 1.94 m (tech.md B33).
    name: "delivery van",
    length: 4.9,
    width: 1.9,
    height: 2.25,
    mass: 2100,
    belt: 1.15,
    cabinRear: -2.37,
    cabinFront: 1.5,
    roofRear: -2.35,
    roofFront: 0.8,
  },
  {
    name: "taxi",
    length: 4.7,
    width: 1.83,
    height: 1.46,
    mass: 1700,
    belt: 0.84,
    cabinRear: -1.45,
    cabinFront: 0.9,
    roofRear: -1,
    roofFront: 0.3,
    paint: 0xe6d9b0,
  },
  {
    // A short saloon: it fits into the box in which the police drive (space.ts in src/police).
    name: "police car",
    length: 4.1,
    width: 1.78,
    height: 1.42,
    mass: 1500,
    belt: 0.8,
    cabinRear: -1.23,
    cabinFront: 0.77,
    roofRear: -0.87,
    roofFront: 0.27,
    paint: 0xb9bdc1,
  },
  {
    name: "high-roof van",
    length: 5.9,
    width: 1.98,
    height: 2.6,
    mass: 2600,
    belt: 1.2,
    cabinRear: -2.86,
    cabinFront: 2.05,
    roofRear: -2.84,
    roofFront: 1.05,
  },
  {
    // The box is higher than the cab: its slope down to the bonnet lies over the roof of the cab.
    name: "box van",
    length: 6.5,
    width: 2.1,
    height: 2.95,
    mass: 3200,
    belt: 1.15,
    cabinRear: -3.2,
    cabinFront: 2.7,
    roofRear: -3.2,
    roofFront: 1.15,
  },
  {
    // REQ-026: two seats, upright, and hardly anything before and behind the wheels.
    name: "tiny car",
    length: 2.7,
    width: 1.65,
    height: 1.55,
    mass: 900,
    belt: 0.93,
    cabinRear: -1.16,
    cabinFront: 0.72,
    roofRear: -1.06,
    roofFront: 0.12,
  },
];

/** The police car (REQ-051): it is no part of the traffic. */
export const POLICE_VARIANT = 8;

/**
 * REQ-103: the two larger vans. They only drive: a parking place is too short for them, so they are
 * not in CAR_MIX, and they come later to the traffic, as the vehicles of the menu do.
 */
export const [HIGH_VAN, BOX_VAN] = [9, 10] as const;

/** REQ-026: the tiny city car drives and parks as the usual types do. */
export const TINY_CAR = 11;

/** REQ-103: the vehicles of the menu that drive in the traffic. They stand as no parked car. */
export const [RED_CAR, BUGGY, BUS] = [
  CAR_SHAPES.length,
  CAR_SHAPES.length + 1,
  CAR_SHAPES.length + 2,
] as const;
export const isMenuType = (variant: number): boolean => variant >= RED_CAR;

type Cabin = Pick<CarShape, "belt" | "cabinRear" | "cabinFront" | "roofRear" | "roofFront">;
const ofMenu = (
  name: string,
  { length, width, height, mass }: VehicleSpec,
  cabin: Cabin,
): CarShape => ({ name, length, width, height, mass, ...cabin });

/** All types that something can hit, with those of the menu: their models are in src/car. */
export const ALL_SHAPES: readonly [CarShape, ...CarShape[]] = [
  ...CAR_SHAPES,
  ofMenu("red car", redHatchback, {
    ...{ belt: 0.88, cabinRear: -1.8, cabinFront: 0.8, roofRear: -1.24, roofFront: 0.2 },
  }),
  ofMenu("buggy", buggy, {
    ...{ belt: 0.86, cabinRear: -1.36, cabinFront: 0.62, roofRear: -0.5, roofFront: 0.12 },
  }),
  // Both ends of the bus are walls up to its roof.
  ofMenu("school bus", bus, {
    ...{ belt: 1.2, cabinRear: -bus.length / 2, cabinFront: bus.length / 2 },
    ...{ roofRear: -bus.length / 2, roofFront: bus.length / 2 },
  }),
];

/**
 * How often each type comes: one turn of the mix has each index of CAR_SHAPES so many times. More than
 * half are hatchbacks, estates and saloons, one in eight is tiny, and three in 48 are vans (REQ-026).
 * The place of a parked car in its list chooses its type here, so a new order changes all of them.
 */
export const CAR_MIX: readonly number[] = [
  ...[0, 1, 2, 3, 11, 4, 0, 5, 2, 0, 1, 4, 11, 0, 2, 6, 5, 11, 1, 0, 1, 2, 5, 7],
  ...[0, 1, 2, 0, 11, 4, 0, 5, 2, 0, 1, 4, 11, 0, 2, 2, 5, 11, 1, 0, 3, 2, 5, 7],
];

const [WHITE, SILVER, GREY, IRON, SLATE] = [0xeff0ee, 0xb4b9be, 0x7b8188, 0x4b5056, 0x33373c];
const [BLACK, NAVY, BLUE, RED, GREEN] = [0x121316, 0x1f3f73, 0x2f6aa8, 0x9d1c20, 0x2f4a3b];

/**
 * Paint colours (sRGB hex), each as often as on German streets (share of new cars, rounded): 32 %
 * grey and silver, 24 % black, 20 % white, 12 % blue, 8 % red, 4 % green.
 */
export const PAINTS: readonly number[] = [
  ...[WHITE, BLACK, SILVER, NAVY, GREY, BLACK, WHITE, IRON, RED, BLACK, SILVER, WHITE, SLATE],
  ...[BLUE, BLACK, GREY, WHITE, GREEN, SLATE, BLACK, NAVY, WHITE, IRON, BLACK, RED],
];

/** REQ-103: the paints of the menu's vehicles, those of the paint shop: the bus is mostly yellow. */
const [BRIGHT_RED, YELLOW, ORANGE, MEADOW, SKY] = [
  0xb8142c, 0xf2c014, 0xe0661a, 0x2f7d46, 0x1746c8,
];
/** The paints of the late types, from HIGH_VAN on. The box of a box van is always white. */
const LATE_PAINTS: readonly (readonly number[])[] = [
  [WHITE, SILVER, WHITE, WHITE, BLUE, WHITE],
  [WHITE, NAVY, WHITE, GREY, RED, WHITE],
  // The tiny car, below its dark roof. Seven, so that each place of the mix gets all of them in turn.
  [WHITE, BRIGHT_RED, SILVER, SKY, YELLOW, WHITE, MEADOW],
  [BRIGHT_RED],
  [BRIGHT_RED, YELLOW, ORANGE, MEADOW, SKY],
  [YELLOW, YELLOW, YELLOW, YELLOW, 0xf0f0ea],
];

/** The type of a car by its number in a list or a draw from the mix. */
export const variantOf = (index: number): number => CAR_MIX[index % CAR_MIX.length] ?? -1;

/** The height (m) of a car of this type. */
export const heightOf = (variant: number): number => (ALL_SHAPES[variant] ?? ALL_SHAPES[0]).height;

/** The paint of a car of this type by its number in a list or a draw. */
export const paintOf = (variant: number, index: number): number => {
  const paints = LATE_PAINTS[variant - HIGH_VAN] ?? PAINTS;
  return CAR_SHAPES[variant]?.paint ?? paints[index % paints.length] ?? 0;
};
