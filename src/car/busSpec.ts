// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The numbers of the school bus (REQ-090): a 10 m bus of 9 t. Its model is in bus.ts.
 * This file takes only types from spec.ts: the list of the vehicles there has the bus, so the values
 * of the red car do not exist yet when this file runs.
 */
import type { Exit, VehicleSpec } from "./spec";

const DEG = Math.PI / 180;
const FULL = { drive: 1, grip: 1 };

export const bus: VehicleSpec & { readonly exit: Exit } = {
  id: "bus",
  colour: "yellow",
  exit: { side: -1, along: 4.35 },
  length: 10,
  width: 2.5,
  height: 3,
  wheelBase: 5.2,
  track: 2.05,
  rearAxleOffset: 2.5,
  wheelRadius: 0.48,
  print: { tread: "tyre", behind: 2.5 },
  mass: 9000,
  massHeight: 1.1,
  yawRadius: 3.1,
  suspension: {
    pitchPerAccel: 0.012,
    rollPerAccel: 0.014,
    maxPitch: 3 * DEG,
    maxRoll: 5 * DEG,
    frequency: 1.1,
    damping: 0.5,
  },
  air: { droop: 0.2, lift: 0.5, hard: 7 },
  kerbHop: 0,
  kerbHurts: false,
  // High enough to look over the roof: the road shows again about 14 m ahead of the bumper.
  camera: { distance: 14, height: 7.2, target: 1.8, rate: 3.5 },
  crushes: false,
  damageShare: 0.4,
  inertia: 1.3,
  maxSpeed: 80 / 3.6,
  reverseMaxSpeed: 10 / 3.6,
  // Gentle: people sit and stand in it.
  brakeDecel: 6,
  rearBrakeUse: 0.75,
  handbrakeDecel: 5,
  gripLimit: 6.5,
  frontGrip: 0.9,
  tractionLimit: 7,
  slidingGrip: 0.8,
  frontPeakSlip: 0.14,
  rearPeakSlip: 0.1,
  steerReserve: 0.75,
  frontDriveShare: 0,
  ground: { carriageway: FULL, sidewalk: FULL, other: { drive: 0.7, grip: 0.7 } },
  // A turning circle of 11 m for the middle.
  maxSteerAngle: 0.8,
  steerSpeed: 1.6,
  steerEase: 10,
  steerSettle: 0.2,
  steerAccel: 4,
  steerSlip: 0.07,
  counterSteer: 1,
  slideFree: 0.08,
  stability: 5,
  dragArea: 4.5,
  rollingCoeff: 0.009,
  idleRpm: 650,
  redlineRpm: 2600,
  cylinders: 6,
  sound: { kind: "bus", pitch: 1, bright: 1, rough: 0, lever: 0.7 },
  engineAt: { ahead: -4.6, height: 1 },
  // A diesel of about 150 kW (205 PS).
  torqueCurve: [
    [650, 480],
    [1200, 760],
    [1700, 760],
    [2200, 660],
    [2600, 500],
  ],
  gearRatios: [6, 3.4, 2, 1.4, 1],
  reverseRatio: 6,
  finalDrive: 4.3,
  efficiency: 0.88,
  launchRpmRise: 600,
  engineBrakeTorquePerRpm: 1 / 12,
  shiftPause: 0.3,
  minGearTime: 0.9,
  upshiftLightRpm: 1500,
  upshiftFullRpm: 2350,
  downshiftDriveRpm: 1000,
  kickdownRpm: 1250,
  downshiftCoastRpm: 850,
};
