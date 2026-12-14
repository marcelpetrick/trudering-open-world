// SPDX-License-Identifier: GPL-3.0-or-later
import { redHatchback } from "./spec";
import type { VehicleSpec } from "./spec";

export const CAR_STEP_SECONDS = 1 / 60;

export interface CarState {
  /** Centre of the footprint in the horizontal world plane. */
  readonly x: number;
  readonly z: number;
  /** Zero faces +Z. Positive angles turn towards +X. */
  readonly heading: number;
  /** Signed longitudinal speed, positive forwards. */
  readonly speed: number;
  readonly steerAngle: number;
}

export interface CarInput {
  readonly throttle: number;
  readonly steer: number;
  readonly brake: boolean;
  readonly handbrake: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function approach(value: number, target: number, maxChange: number): number {
  return value + clamp(target - value, -maxChange, maxChange);
}

function driveSpeed(speed: number, throttle: number, spec: VehicleSpec): number {
  const limit = throttle < 0 ? spec.reverseMaxSpeed : spec.maxSpeed;
  const speedFraction = clamp((speed * Math.sign(throttle)) / limit, 0, 1);
  const engine = throttle * spec.engineAccel * (1 - 0.7 * speedFraction ** 4);
  const resistance = spec.rollingResistance + spec.drag * speed ** 2;
  const poweredSpeed = speed + engine * CAR_STEP_SECONDS;
  const next = approach(poweredSpeed, 0, resistance * CAR_STEP_SECONDS);
  return clamp(next, -spec.reverseMaxSpeed, spec.maxSpeed);
}

/** Advance one 60 Hz tick. The caller owns the fixed-step accumulator. */
export function stepCar(
  state: CarState,
  input: CarInput,
  spec: VehicleSpec = redHatchback,
): CarState {
  const brake = input.handbrake ? spec.handbrakeDecel : spec.brakeDecel;
  const braking = input.brake || input.handbrake;
  const speed = braking
    ? approach(state.speed, 0, brake * CAR_STEP_SECONDS)
    : driveSpeed(state.speed, clamp(input.throttle, -1, 1), spec);
  const movingTime = braking
    ? Math.min(CAR_STEP_SECONDS, Math.abs(state.speed) / brake)
    : CAR_STEP_SECONDS;
  const distance = ((state.speed + speed) / 2) * movingTime;

  const speedSquared = Math.max(state.speed ** 2, speed ** 2);
  const gripAngle = Math.atan((spec.gripLimit * spec.wheelBase) / speedSquared);
  const lock = Math.min(spec.maxSteerAngle, gripAngle);
  const target = clamp(input.steer, -1, 1) * lock;
  const steerAngle = clamp(
    approach(state.steerAngle, target, spec.steerSpeed * CAR_STEP_SECONDS),
    -lock,
    lock,
  );

  const yaw = (distance * Math.tan(steerAngle)) / spec.wheelBase;
  const middleHeading = state.heading + yaw / 2;
  const chord = yaw === 0 ? distance : distance * (Math.sin(yaw / 2) / (yaw / 2));
  return {
    x: state.x + chord * Math.sin(middleHeading),
    z: state.z + chord * Math.cos(middleHeading),
    heading: state.heading + yaw,
    speed,
    steerAngle,
  };
}
