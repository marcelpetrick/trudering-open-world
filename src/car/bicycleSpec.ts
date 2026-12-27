// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The numbers of the kids' bicycle (REQ-093). The game does not offer it yet; its model is in
 * bicycle.ts. The rider is its engine: the engine speed is the turns of the crank in a minute, and
 * the torque is the one at the crank. This file takes only types from spec.ts, as busSpec.ts.
 */
import type { VehicleSpec } from "./spec";

const DEG = Math.PI / 180;
const FULL = { drive: 1, grip: 1 };
/** It has one gear, so it never shifts. */
const NEVER = 1e9;

/** What a vehicle has that the menu does not know yet. */
export interface BicycleSpec extends Omit<VehicleSpec, "id"> {
  readonly id: string;
  /** Its paint until the player chooses one: an id of CAR_COLOURS. */
  readonly colour: string;
  /** Its touch throws no car and breaks nothing. */
  readonly soft: true;
}

export const bicycle: BicycleSpec = {
  id: "bicycle",
  name: "Kids’ bicycle",
  drives: "Small and quiet, with a bell; no hedge and no fence gives way.",
  colour: "turquoise",
  soft: true,
  length: 1.5,
  width: 0.56,
  // With the cat, without the rider.
  height: 1,
  wheelBase: 0.92,
  track: 0,
  rearAxleOffset: 0.46,
  wheelRadius: 0.25,
  print: { tread: "tyre", behind: 0 },
  // With the rider.
  mass: 90,
  massHeight: 0.3,
  yawRadius: 0.5,
  suspension: {
    pitchPerAccel: 0.006,
    rollPerAccel: 0.008,
    maxPitch: 5 * DEG,
    maxRoll: 7 * DEG,
    frequency: 1.5,
    damping: 0.6,
  },
  air: { droop: 0.2, lift: 0.7, hard: 9 },
  kerbHop: 0,
  kerbHurts: false,
  camera: { distance: 4.2, height: 2.1, target: 1, rate: 7 },
  crushes: false,
  damageShare: 0,
  inertia: 1.05,
  maxSpeed: 22 / 3.6,
  reverseMaxSpeed: 4 / 3.6,
  brakeDecel: 4,
  rearBrakeUse: 1,
  handbrakeDecel: 4,
  gripLimit: 7,
  frontGrip: 0.9,
  tractionLimit: 7,
  slidingGrip: 0.8,
  frontPeakSlip: 0.14,
  rearPeakSlip: 0.1,
  steerReserve: 0.75,
  frontDriveShare: 0,
  ground: { carriageway: FULL, sidewalk: FULL, other: { drive: 0.75, grip: 0.8 } },
  maxSteerAngle: 0.7,
  steerSpeed: 3,
  steerEase: 10,
  steerSettle: 0.2,
  steerAccel: 3.2,
  steerSlip: 0.07,
  counterSteer: 1,
  slideFree: 0.08,
  stability: 5,
  dragArea: 0.55,
  rollingCoeff: 0.012,
  idleRpm: 0,
  redlineRpm: 110,
  cylinders: 0,
  engineAt: { ahead: 0, height: 0.5 },
  torqueCurve: [
    [0, 85],
    [50, 70],
    [110, 25],
  ],
  gearRatios: [1],
  reverseRatio: 1,
  // One turn of the crank turns the wheel 2.4 times.
  finalDrive: 0.42,
  efficiency: 0.95,
  launchRpmRise: 0,
  engineBrakeTorquePerRpm: 0,
  shiftPause: 0,
  minGearTime: 0,
  upshiftLightRpm: NEVER,
  upshiftFullRpm: NEVER,
  downshiftDriveRpm: 0,
  kickdownRpm: 0,
  downshiftCoastRpm: 0,
};
