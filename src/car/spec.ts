// SPDX-License-Identifier: GPL-3.0-or-later
/** Distances are in metres, angles in radians, and rates use seconds. */
export interface VehicleSpec {
  /** Forward speed limit in m/s: 200 km/h (owner 2026-12-15). */
  readonly maxSpeed: number;
  readonly reverseMaxSpeed: number;
  /** Service-brake deceleration through 60 km/h and at 75 km/h, in m/s². */
  readonly brakeDecel: number;
  readonly peakBrakeDecel: number;
  readonly handbrakeDecel: number;
  /** Longitudinal deceleration with only the rear axle locked, in m/s². */
  readonly lockedRearDecel: number;
  /** Slip angles at the lateral grip peaks, in radians. */
  readonly frontPeakSlip: number;
  readonly rearPeakSlip: number;
  /** Radius of gyration about the vertical axis, in metres. */
  readonly yawRadius: number;
  readonly wheelBase: number;
  /** Distance from the footprint centre back to the rear axle. */
  readonly rearAxleOffset: number;
  readonly maxSteerAngle: number;
  /** Fastest steering rate in rad/s. */
  readonly steerSpeed: number;
  /** The steering rate is this (1/s) times the remaining angle, plus steerSettle. */
  readonly steerEase: number;
  readonly steerSettle: number;
  /** Largest lateral acceleration in m/s². */
  readonly gripLimit: number;
  readonly mass: number;
  readonly wheelRadius: number;
  /** Drag coefficient times frontal area in m². */
  readonly dragArea: number;
  /** Rolling resistance as a fraction of the weight. */
  readonly rollingCoeff: number;
  readonly idleRpm: number;
  readonly redlineRpm: number;
  /** Engine torque in N·m at an engine speed in rpm, linear in between. */
  readonly torqueCurve: readonly (readonly [rpm: number, torque: number])[];
  readonly gearRatios: readonly number[];
  readonly reverseRatio: number;
  readonly finalDrive: number;
  /** Share of the engine torque that reaches the wheels. */
  readonly efficiency: number;
  /** Extra engine speed in rpm at full throttle while the clutch slips in first or reverse. */
  readonly launchRpmRise: number;
  /** Engine braking force per rpm, as a torque in N·m. */
  readonly engineBrakeTorquePerRpm: number;
  /** No drive force for this long after a shift, in s. */
  readonly shiftPause: number;
  /** A gear is held at least this long, in s. */
  readonly minGearTime: number;
  /** Shift up at this wheel-side engine speed (rpm) at light and at full throttle. */
  readonly upshiftLightRpm: number;
  readonly upshiftFullRpm: number;
  /** Shift down below this wheel-side engine speed (rpm) with and without throttle. */
  readonly downshiftDriveRpm: number;
  readonly downshiftCoastRpm: number;
}

export const CAR_LENGTH = 4.1;
export const CAR_WIDTH = 1.8;

export const redHatchback: VehicleSpec = {
  maxSpeed: 200 / 3.6,
  reverseMaxSpeed: 4,
  brakeDecel: 7.5,
  peakBrakeDecel: 11.5,
  handbrakeDecel: 10,
  lockedRearDecel: 3.5,
  frontPeakSlip: 0.09,
  rearPeakSlip: 0.14,
  yawRadius: 1.12,
  wheelBase: 2.6,
  rearAxleOffset: 1.3,
  maxSteerAngle: 0.53,
  steerSpeed: 2.6,
  steerEase: 10,
  steerSettle: 0.2,
  gripLimit: 5.5,
  mass: 1250,
  wheelRadius: 0.32,
  dragArea: 0.656,
  rollingCoeff: 0.013,
  idleRpm: 900,
  redlineRpm: 6800,
  // A revvy 2 l four: about 141 kW (192 PS) at 6000 rpm. With the gears below it gives
  // 0-100 km/h in about 7.7 s and 0-200 km/h in about 30 s (checked in physics.test.ts).
  torqueCurve: [
    [1000, 95],
    [2000, 130],
    [3000, 165],
    [4000, 195],
    [5000, 218],
    [6000, 225],
    [6800, 210],
  ],
  // Six gears: the 5th tops out at about 190 km/h, so the 6th carries the car to the 200 km/h limit.
  gearRatios: [3.0, 2.0, 1.52, 1.24, 1.04, 0.87],
  reverseRatio: 3.2,
  finalDrive: 3.9,
  efficiency: 0.88,
  launchRpmRise: 1500,
  engineBrakeTorquePerRpm: 1 / 150,
  shiftPause: 0.25,
  minGearTime: 0.8,
  upshiftLightRpm: 2500,
  upshiftFullRpm: 6400,
  downshiftDriveRpm: 2000,
  downshiftCoastRpm: 1500,
};
