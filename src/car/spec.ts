// SPDX-License-Identifier: GPL-3.0-or-later
/** Distances are in metres, angles in radians, and rates use seconds. */
export interface VehicleSpec {
  readonly maxSpeed: number;
  readonly reverseMaxSpeed: number;
  readonly engineAccel: number;
  readonly brakeDecel: number;
  readonly handbrakeDecel: number;
  readonly wheelBase: number;
  readonly maxSteerAngle: number;
  readonly steerSpeed: number;
  readonly drag: number;
  readonly rollingResistance: number;
  readonly gripLimit: number;
}

export const CAR_LENGTH = 4.1;
export const CAR_WIDTH = 1.8;

export const redHatchback: VehicleSpec = {
  maxSpeed: 14,
  reverseMaxSpeed: 4,
  engineAccel: 4.2,
  brakeDecel: 7.5,
  handbrakeDecel: 10,
  wheelBase: 2.6,
  maxSteerAngle: 0.53,
  steerSpeed: 2.6,
  drag: 0.004,
  rollingResistance: 0.17,
  gripLimit: 5.5,
};
