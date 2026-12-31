// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-098: how each car of the street drives when the player has taken it. The sizes, the mass and
 * the wheels are those of the drawn car (carShapes.ts, carDesigns.ts); here is what makes one type
 * feel different from another. The table of the results is in docs/tech.md.
 */
import { CAR_DESIGNS, type CarDesign } from "../cars/carDesigns";
import {
  CAR_SHAPES,
  HIGH_VAN,
  POLICE_VARIANT,
  RED_CAR,
  TINY_CAR,
  type CarShape,
} from "../cars/carShapes";
import { MENU_SPECS } from "../cars/streetVehicles";
import { redHatchback, type VehicleSpec } from "./spec";
import type { TakenType } from "./taken";

/** Half the width of a tyre (m): the middle of a wheel is so far inside the car. */
const HALF_TYRE = 0.1;
const KMH = 1 / 3.6;
/** Shares of the size of a car: the height of its mass, and its radius of gyration. */
const MASS_HEIGHT = 0.35;
const YAW_RADIUS = 0.29;

interface Feel {
  /** Top speed (km/h), and the torque of the engine as a multiple of that of the red car. */
  readonly top: number;
  readonly torque: number;
  /** The rest is as in the red car. */
  readonly more: Partial<VehicleSpec>;
}

/** Soft springs and a high body: it leans and dives more than the red car. */
const TALL: VehicleSpec["suspension"] = {
  ...redHatchback.suspension,
  ...{ pitchPerAccel: 0.009, rollPerAccel: 0.013, frequency: 1.25 },
};
const TIGHT: VehicleSpec["suspension"] = {
  ...redHatchback.suspension,
  ...{ pitchPerAccel: 0.004, rollPerAccel: 0.005, frequency: 1.8 },
};
/**
 * Off the gas the engine brakes the driven wheels. At the rear alone that takes their side grip, and
 * on grass such a car went on turning by itself. So its engine brakes only this much of the red car's.
 */
const REAR_DRIVE: Partial<VehicleSpec> = {
  frontDriveShare: 0,
  engineBrakeTorquePerRpm: 0.3 * redHatchback.engineBrakeTorquePerRpm,
};
/**
 * A big box on small wheels, which shoves other cars aside and hardly minds. Its slide is short and
 * shallow, and it catches itself; without numbers for it the handbrake would spin the van round.
 */
const BOX: Partial<VehicleSpec> = {
  ...{ ...REAR_DRIVE, suspension: TALL, dragArea: 1.15, reverseMaxSpeed: 4 },
  ...{ steerSpeed: 2, steerSettle: 0.15 },
  drift: { grip: 0.85, deep: 0.42, shallow: 0.24, softer: 0.3, calm: 4 },
};

/** REQ-103: the larger vans lean and nod even more, and their long wheelbase turns slowly. */
const LARGE: Partial<VehicleSpec> = {
  ...BOX,
  ...{ steerSpeed: 1.7, maxSteerAngle: 0.62, shiftPause: 0.45, reverseMaxSpeed: 3.5 },
  suspension: { ...TALL, pitchPerAccel: 0.011, rollPerAccel: 0.017, frequency: 1.1 },
};

/** The first types, in the order of CAR_SHAPES: up to the police car. */
const FEELS: readonly Feel[] = [
  // Hatchback: it corners best.
  {
    ...{ top: 185, torque: 0.86 },
    more: {
      ...{ suspension: TIGHT, gripLimit: 11, frontGrip: 0.94, steerAccel: 10.9 },
      ...{ brakeDecel: 9.9, steerSpeed: 2.8 },
      sound: { kind: "small", pitch: 1, bright: 1, rough: 0, lever: 1, level: 1 },
    },
  },
  // Saloon: the highest top speed of the street, and calm there.
  {
    ...{ top: 225, torque: 1.3 },
    more: {
      ...{ ...REAR_DRIVE, dragArea: 0.6, stability: 6, brakeDecel: 9.6 },
      ...{ gripLimit: 9.3, steerAccel: 9.2, shiftPause: 0.22 },
      sound: { kind: "sports", pitch: 0.92, bright: 0.8, rough: 0, lever: 0.9, level: 0.85 },
    },
  },
  // Estate: a bit of everything, and a tail that swings out wide.
  {
    ...{ top: 205, torque: 1.12 },
    more: {
      ...{ ...REAR_DRIVE, dragArea: 0.68, brakeDecel: 9.5, gripLimit: 9.1, steerAccel: 9 },
      drift: { grip: 0.78, deep: 0.8, shallow: 0.45, softer: 0.3, calm: 2.6 },
      sound: { pitch: 0.95, bright: 0.9, rough: 0, lever: 0.95, level: 0.95 },
    },
  },
  // Van: slow and heavy.
  {
    ...{ top: 160, torque: 0.94 },
    more: {
      ...{ ...BOX, brakeDecel: 8.4, gripLimit: 7.8, steerAccel: 7.6, damageShare: 0.7 },
      ...{ shiftPause: 0.35 },
      sound: { kind: "diesel", pitch: 0.95, bright: 1, rough: 0, lever: 0.8, level: 1.05 },
    },
  },
  // Small car: light and nimble, with the tightest turn.
  {
    ...{ top: 165, torque: 0.66 },
    more: {
      ...{ maxSteerAngle: 0.66, steerSpeed: 3.6, steerEase: 13, brakeDecel: 9.4 },
      ...{ gripLimit: 9.9, steerAccel: 10, stability: 4, shiftPause: 0.2 },
      sound: { kind: "small", pitch: 1.12, bright: 1.25, rough: 0.1, lever: 1.15, level: 0.9 },
    },
  },
  // SUV: it drives on through grass and mud, and kerbs do not hurt it.
  {
    ...{ top: 190, torque: 1.25 },
    more: {
      ...{ suspension: TALL, frontDriveShare: 0.45, dragArea: 0.85, brakeDecel: 9 },
      ...{ gripLimit: 8.7, steerAccel: 8.5, kerbHurts: false },
      ground: {
        carriageway: { drive: 1, grip: 1 },
        sidewalk: { drive: 1, grip: 0.92 },
        other: { drive: 0.92, grip: 0.82 },
      },
      sound: { kind: "diesel", pitch: 1.06, bright: 1.1, rough: 0, lever: 0.9, level: 0.95 },
    },
  },
  // Delivery van: the slowest and the heaviest, which rams best.
  {
    ...{ top: 145, torque: 0.9 },
    more: {
      ...{ ...BOX, dragArea: 1.5, brakeDecel: 7.9, gripLimit: 7.3, steerAccel: 7.1 },
      ...{ damageShare: 0.55, shiftPause: 0.4, maxSteerAngle: 0.6 },
      sound: { kind: "diesel", pitch: 0.85, bright: 0.85, rough: 0.15, lever: 0.75, level: 1.1 },
    },
  },
  // Taxi: always in a hurry. It starts faster than all others of the street.
  {
    ...{ top: 195, torque: 1.85 },
    more: {
      ...{ frontDriveShare: 0.4, brakeDecel: 9.5, gripLimit: 9, steerAccel: 8.9 },
      ...{ shiftPause: 0.12, launchRpmRise: 2200 },
      // The electric car of the street: it starts at once and pauses the least between two gears.
      sound: { kind: "electric", pitch: 1, bright: 1, rough: 0, lever: 1 },
    },
  },
];

/** REQ-103: the larger vans, from HIGH_VAN on. */
const LARGE_FEELS: readonly Feel[] = [
  // High-roof van: slower than the delivery van, and it leans more.
  {
    ...{ top: 140, torque: 1 },
    more: {
      ...{ ...LARGE, dragArea: 1.75, brakeDecel: 7.5, gripLimit: 6.9, steerAccel: 6.7 },
      damageShare: 0.48,
      sound: { kind: "diesel", pitch: 0.8, bright: 0.85, rough: 0.15, lever: 0.72, level: 1.1 },
    },
  },
  // Box van: the heaviest car of the street, which leans most and rams best.
  {
    ...{ top: 125, torque: 1.08 },
    more: {
      ...{ ...LARGE, dragArea: 2.3, brakeDecel: 7, gripLimit: 6.4, steerAccel: 6.2 },
      ...{ damageShare: 0.4, shiftPause: 0.5 },
      suspension: { ...TALL, pitchPerAccel: 0.012, rollPerAccel: 0.021, frequency: 1 },
      sound: { kind: "diesel", pitch: 0.74, bright: 0.75, rough: 0.2, lever: 0.7, level: 1.15 },
    },
  },
];

/** REQ-026: the tiny car is the lightest. It hops round corners, but its small engine gives up early. */
const TINY_FEEL: Feel = {
  ...{ top: 162, torque: 0.5 },
  more: {
    ...{ maxSteerAngle: 0.7, steerSpeed: 3.8, steerEase: 13, brakeDecel: 9.2 },
    ...{ gripLimit: 9.6, steerAccel: 9.7, stability: 5, shiftPause: 0.2 },
    // As it is so light, the engine of the red car would drag its front tyres off their way on grass.
    engineBrakeTorquePerRpm: 0.5 * redHatchback.engineBrakeTorquePerRpm,
    // Short springs under a high body: it nods and leans.
    suspension: { ...TALL, frequency: 1.7 },
    sound: { kind: "small", pitch: 1.22, bright: 1.35, rough: 0.15, lever: 1.2, level: 0.85 },
  },
};

/** The best prize: faster than every other car of the game, and still easy to hold. */
const POLICE_FEEL: Feel = {
  ...{ top: 250, torque: 2.1 },
  more: {
    ...{ suspension: TIGHT, frontDriveShare: 0.45, dragArea: 0.58, stability: 7 },
    ...{ brakeDecel: 10.6, gripLimit: 10.6, tractionLimit: 12, frontGrip: 0.92, steerAccel: 10.4 },
    ...{ shiftPause: 0.1, minGearTime: 0.5, launchRpmRise: 2600, reverseMaxSpeed: 6 },
    horn: "siren",
    sound: { kind: "sports", pitch: 1, bright: 1.3, rough: 0, lever: 1.1, level: 1.1 },
  },
};

function specOf(type: TakenType, { top, torque, more }: Feel): VehicleSpec {
  const variant = type === "police" ? POLICE_VARIANT : type;
  const { length, width, height, mass, belt } = CAR_SHAPES[variant] as CarShape;
  const { front, rear, wheel } = CAR_DESIGNS[variant] as CarDesign;
  const maxSpeed = top * KMH;
  // The engine turns as fast at the top speed as that of the red car does at its own.
  const gearing =
    (redHatchback.maxSpeed / maxSpeed) *
    (wheel / redHatchback.wheelRadius) *
    redHatchback.finalDrive;
  return {
    ...redHatchback,
    taken: type,
    horn: `street${variant}`,
    ...{ length, width, height, mass, maxSpeed },
    ...{ wheelBase: front - rear, rearAxleOffset: -rear, wheelRadius: wheel },
    track: width - 2 * HALF_TYRE,
    print: { tread: "tyre", behind: -rear },
    ...{ massHeight: MASS_HEIGHT * height, yawRadius: YAW_RADIUS * length },
    camera: {
      ...redHatchback.camera,
      distance: redHatchback.camera.distance + 0.9 * (length - redHatchback.length),
      height: redHatchback.camera.height + 0.8 * (height - redHatchback.height),
      target: redHatchback.camera.target + 0.4 * (height - redHatchback.height),
    },
    engineAt: { ahead: front, height: belt + 0.05 },
    torqueCurve: redHatchback.torqueCurve.map(([rpm, newton]) => [rpm, torque * newton] as const),
    finalDrive: gearing,
    ...more,
  };
}

/** One for each body type by its place in CAR_SHAPES, without the police car. */
const STREET_SPECS = new Map(
  [
    ...FEELS.entries(),
    ...LARGE_FEELS.map((feel, i) => [HIGH_VAN + i, feel] as const),
    [TINY_CAR, TINY_FEEL] as const,
  ].map(([variant, feel]) => [variant, specOf(variant, feel)]),
);
const POLICE_SPEC = specOf("police", POLICE_FEEL);

/**
 * REQ-103: a red car, a buggy or a school bus of the traffic drives as that of the menu. `taken` tells
 * the two apart, so that the menu marks only the own one (A-263).
 */
const MENU_TAKEN = MENU_SPECS.map((spec, i): VehicleSpec => ({ ...spec, taken: RED_CAR + i }));

/** True for the vehicles with the numbers of the menu, also those from the traffic. */
export const isMenuSpec = ({ taken }: Pick<VehicleSpec, "taken">): boolean =>
  taken === undefined || (taken !== "police" && taken >= RED_CAR);

/** All types that are drawn as the cars of the street. */
export const TAKEN_TYPES: readonly TakenType[] = [...STREET_SPECS.keys(), "police"];

/** The numbers of a type; an unknown one drives as the hatchback. */
export const specOfType = (type: TakenType): VehicleSpec =>
  type === "police" || type === POLICE_VARIANT
    ? POLICE_SPEC
    : (STREET_SPECS.get(type) ??
      MENU_TAKEN[type - RED_CAR] ??
      (STREET_SPECS.get(0) as VehicleSpec));
