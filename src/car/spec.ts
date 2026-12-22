// SPDX-License-Identifier: GPL-3.0-or-later
import type { RoadSurface } from "../roads/height";

/** What a kind of ground leaves of the full drive force and of the full side grip. */
export interface GroundGrip {
  readonly drive: number;
  readonly grip: number;
}

/** How the body leans on its springs (visual). */
export interface Suspension {
  /** Body angle in radians for each m/s² of acceleration. */
  readonly pitchPerAccel: number;
  readonly rollPerAccel: number;
  /** Largest body angles from acceleration, in radians. */
  readonly maxPitch: number;
  readonly maxRoll: number;
  /** Natural frequency in Hz and damping ratio of the body springs. */
  readonly frequency: number;
  readonly damping: number;
}

/**
 * Every number that makes one vehicle drive differently from another. Another vehicle needs
 * another object of this type and its own model. Distances are in metres, angles in radians, and
 * rates use seconds.
 */
export interface VehicleSpec {
  /** Size of the collision box. */
  readonly length: number;
  readonly width: number;
  readonly wheelBase: number;
  /** Distance between the left and right wheels. */
  readonly track: number;
  /** Distance from the footprint centre back to the rear axle. The centre carries the mass. */
  readonly rearAxleOffset: number;
  readonly wheelRadius: number;
  readonly mass: number;
  /** Height of the centre of mass: how much load moves forwards under braking. */
  readonly massHeight: number;
  /** Radius of gyration about the vertical axis. */
  readonly yawRadius: number;
  readonly suspension: Suspension;

  /** Forward speed limit in m/s: 200 km/h (owner 2026-12-15). */
  readonly maxSpeed: number;
  readonly reverseMaxSpeed: number;
  /** Service-brake deceleration in m/s², the same on every ground (REQ-027). */
  readonly brakeDecel: number;
  /** The rear tyres brake with this share of the grip the front ones use, so the tail stays put. */
  readonly rearBrakeUse: number;
  /** Quick stop with the handbrake while driving straight on or parking, in m/s². */
  readonly handbrakeDecel: number;

  /** Largest lateral acceleration in m/s² on the carriageway. */
  readonly gripLimit: number;
  /** Side grip of the front tyres against the rear ones: below 1 the car pushes wide first. */
  readonly frontGrip: number;
  /** Largest acceleration along the tyre in m/s²: driving and braking use up this budget. */
  readonly tractionLimit: number;
  /** Share of the peak grip that is left when a tyre slides. */
  readonly slidingGrip: number;
  /**
   * Slip angles at the lateral grip peaks. The front one must be the larger one: the rear axle
   * is then the stiffer one, and the car stays stable at any speed.
   */
  readonly frontPeakSlip: number;
  readonly rearPeakSlip: number;
  /** Side grip that traction control keeps at a driven axle under full throttle, 0 to 1. */
  readonly steerReserve: number;
  /** Share of the drive force at the front axle: 1 front, 0 rear, between them all-wheel drive. */
  readonly frontDriveShare: number;
  /** Drive force and side grip on each kind of ground (REQ-027, A-24). */
  readonly ground: Readonly<Record<RoadSurface, GroundGrip>>;

  readonly maxSteerAngle: number;
  /** Fastest steering rate in rad/s. */
  readonly steerSpeed: number;
  /** The steering rate is this (1/s) times the remaining angle, plus steerSettle. */
  readonly steerEase: number;
  readonly steerSettle: number;
  /** Full lock at speed asks for this lateral acceleration (m/s²) plus this front slip (rad). */
  readonly steerAccel: number;
  readonly steerSlip: number;
  /**
   * In a slide the front wheels follow the path by this share of the slip angle: not at all up to
   * slideFree (rad), and fully from twice that angle.
   */
  readonly counterSteer: number;
  readonly slideFree: number;
  /** Stability control: damping (1/s) of the turn of the car against its path. */
  readonly stability: number;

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
  /** Shift down below this engine speed (rpm) at light throttle, at full throttle, and off the gas. */
  readonly downshiftDriveRpm: number;
  readonly kickdownRpm: number;
  readonly downshiftCoastRpm: number;
}

const HALF_GRIP: GroundGrip = { drive: 0.5, grip: 0.5 };
const DEG = Math.PI / 180;

export const redHatchback: VehicleSpec = {
  length: 4.1,
  width: 1.8,
  wheelBase: 2.6,
  track: 1.56,
  rearAxleOffset: 1.3,
  wheelRadius: 0.32,
  mass: 1250,
  massHeight: 0.53,
  yawRadius: 1.2,
  suspension: {
    pitchPerAccel: 0.006,
    rollPerAccel: 0.008,
    maxPitch: 5 * DEG,
    maxRoll: 7 * DEG,
    frequency: 1.5,
    damping: 0.6,
  },
  maxSpeed: 200 / 3.6,
  reverseMaxSpeed: 4,
  // 100 km/h to rest in 39.8 m (A-11: 40 m).
  brakeDecel: 9.7,
  rearBrakeUse: 0.75,
  handbrakeDecel: 10,
  gripLimit: 9.6,
  frontGrip: 0.9,
  tractionLimit: 10.8,
  slidingGrip: 0.8,
  frontPeakSlip: 0.14,
  rearPeakSlip: 0.1,
  steerReserve: 0.75,
  frontDriveShare: 1,
  ground: { carriageway: { drive: 1, grip: 1 }, sidewalk: HALF_GRIP, other: HALF_GRIP },
  maxSteerAngle: 0.53,
  steerSpeed: 2.6,
  steerEase: 10,
  steerSettle: 0.2,
  steerAccel: 9.5,
  steerSlip: 0.07,
  counterSteer: 1,
  slideFree: 0.08,
  stability: 5,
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
  // About 27 N·m at 2000 rpm with the throttle shut, usual for a 2 l petrol engine.
  engineBrakeTorquePerRpm: 1 / 75,
  shiftPause: 0.25,
  minGearTime: 0.8,
  upshiftLightRpm: 2500,
  upshiftFullRpm: 6400,
  downshiftDriveRpm: 2000,
  kickdownRpm: 3500,
  downshiftCoastRpm: 1500,
};

/** Size of the player's car, for the modules that only need its footprint. */
export const CAR_LENGTH = redHatchback.length;
export const CAR_WIDTH = redHatchback.width;
