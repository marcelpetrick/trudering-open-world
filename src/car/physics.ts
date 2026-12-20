// SPDX-License-Identifier: GPL-3.0-or-later
import type { RoadSurface } from "../roads/height";
import { redHatchback } from "./spec";
import type { VehicleSpec } from "./spec";

export const CAR_STEP_SECONDS = 1 / 60;

const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;
const RPM_PER_RAD_S = 60 / (2 * Math.PI);
/** Below this speed (m/s) the gearbox picks first or reverse by the pedal. */
const STANDSTILL = 0.5;
/** Below this speed (m/s) there is no engine braking: resistance stops the car. */
const CRAWL = 0.05;
/** A throttle at or above this value counts as "on the gas" for shifting. */
const GAS = 0.1;

/** State of the engine and the automatic gearbox. */
export interface DriveState {
  /** 1 to 6 forwards (see the spec), -1 for reverse. */
  readonly gear: number;
  /** Seconds since the last gear change, up to the minimum time a gear is held. */
  readonly gearTime: number;
  /** Seconds of no drive force left after a shift. */
  readonly shiftTime: number;
  readonly rpm: number;
  /** The service brake is pressed: the brake lights glow. */
  readonly braking: boolean;
}

export interface CarState {
  /** Centre of the footprint in the horizontal world plane. */
  readonly x: number;
  readonly z: number;
  /** Zero faces +Z. Positive angles turn towards +X. */
  readonly heading: number;
  /** Signed longitudinal speed of the rear axle, positive forwards. */
  readonly speed: number;
  readonly steerAngle: number;
  /** Engine and gearbox. A car without it starts in first gear at idle. */
  readonly drive?: DriveState;
}

export interface CarInput {
  /** Gas pedal from -1 (reverse) to 1. Against the direction of travel it is not a brake. */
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

/** The gear shown on the dashboard: "R" or the forward gear number. */
export function gearLabel(state: Pick<CarState, "drive">): string {
  const gear = state.drive?.gear ?? 1;
  return gear < 0 ? "R" : String(gear);
}

/** Engine torque in N·m: the curve, linear between its points and flat beyond both ends. */
export function engineTorque(rpm: number, curve: VehicleSpec["torqueCurve"]): number {
  const [first, ...rest] = curve;
  let [lowRpm, lowTorque] = first ?? [0, 0];
  if (rpm <= lowRpm) return lowTorque;
  for (const [highRpm, highTorque] of rest) {
    if (rpm <= highRpm) {
      return lowTorque + ((highTorque - lowTorque) * (rpm - lowRpm)) / (highRpm - lowRpm);
    }
    [lowRpm, lowTorque] = [highRpm, highTorque];
  }
  return lowTorque;
}

function totalRatio(gear: number, spec: VehicleSpec): number {
  const ratio = gear < 0 ? spec.reverseRatio : (spec.gearRatios[gear - 1] ?? 1);
  return ratio * spec.finalDrive;
}

/** Engine speed that the wheels force on the engine in a gear, in rpm. */
function wheelRpm(speed: number, gear: number, spec: VehicleSpec): number {
  return (Math.abs(speed) / spec.wheelRadius) * RPM_PER_RAD_S * totalRatio(gear, spec);
}

/** Pick first or reverse at rest, then shift up and down by the engine speed. */
function selectGear(
  drive: DriveState,
  speed: number,
  throttle: number,
  braking: boolean,
  spec: VehicleSpec,
): Pick<DriveState, "gear" | "gearTime" | "shiftTime"> {
  let { gear } = drive;
  if (Math.abs(speed) < STANDSTILL) {
    if (!braking && throttle < 0) gear = -1;
    else if (!braking && throttle > 0 && gear < 0) gear = 1;
    else if (gear > 1) gear = 1;
  }
  if (gear !== drive.gear) return { gear, gearTime: 0, shiftTime: drive.shiftTime };

  const gas = gear > 0 ? Math.max(0, throttle) : 0;
  if (gear < 0 || drive.shiftTime > 0 || drive.gearTime < spec.minGearTime) return drive;
  const rpm = wheelRpm(speed, gear, spec);
  const upshift = spec.upshiftLightRpm + (spec.upshiftFullRpm - spec.upshiftLightRpm) * gas;
  const downshift = gas < GAS || braking ? spec.downshiftCoastRpm : spec.downshiftDriveRpm;
  if (gas >= GAS && !braking && rpm >= upshift && gear < spec.gearRatios.length) {
    return { gear: gear + 1, gearTime: 0, shiftTime: spec.shiftPause };
  }
  if (rpm < downshift && gear > 1) {
    return { gear: gear - 1, gearTime: 0, shiftTime: spec.shiftPause };
  }
  return drive;
}

function engineRpm(speed: number, gear: number, gas: number, spec: VehicleSpec): number {
  const slipping = gear === 1 || gear === -1 ? spec.launchRpmRise * gas : 0;
  const rpm = Math.max(wheelRpm(speed, gear, spec), spec.idleRpm + slipping);
  return Math.min(rpm, spec.redlineRpm);
}

/**
 * Share of the engine drive force that the ground passes on (REQ-027, assumption A-24): all of
 * it on the asphalt carriageway, half on a sidewalk, grass or any other ground.
 */
export function surfaceTraction(surface: RoadSurface): number {
  return surface === "carriageway" ? 1 : 0.5;
}

/** Speed after one tick of engine, resistances and engine braking. */
function driveSpeed(
  speed: number,
  gear: number,
  gas: number,
  rpm: number,
  shifting: boolean,
  spec: VehicleSpec,
  traction: number,
): number {
  const ratio = totalRatio(gear, spec);
  const wheelForce = (torque: number) => (torque * ratio * spec.efficiency) / spec.wheelRadius;
  const direction = gear < 0 ? -1 : 1;
  let force = 0;
  if (shifting) {
    force = 0;
  } else if (gas > 0) {
    force = wheelForce(engineTorque(rpm, spec.torqueCurve) * gas) * traction;
    if (wheelRpm(speed, gear, spec) >= spec.redlineRpm) force = 0;
    force *= direction;
  } else if (Math.abs(speed) > CRAWL) {
    force = -Math.sign(speed) * wheelForce(rpm * spec.engineBrakeTorquePerRpm);
  }
  const heading = Math.sign(speed);
  const resistance =
    heading *
    (0.5 * AIR_DENSITY * spec.dragArea * speed ** 2 + spec.rollingCoeff * spec.mass * GRAVITY);
  const next = speed + ((force - resistance) / spec.mass) * CAR_STEP_SECONDS;
  // Resistances and engine braking stop the car; they never reverse it.
  const pushing = force !== 0 && Math.sign(force) !== -heading;
  const crossed = heading !== 0 && Math.sign(next) !== heading && !pushing;
  return clamp(crossed ? 0 : next, -spec.reverseMaxSpeed, spec.maxSpeed);
}

/** Engine and tyre values for the engine sound (src/audio), once per tick. */
export interface CarTelemetry {
  readonly rpm: number;
  /** -1 for reverse, 1 to 6 forwards. */
  readonly gear: number;
  /** Gas pedal from -1 (reverse) to 1. */
  readonly throttle: number;
  /** 1 while the service brake or the handbrake is pressed, else 0. */
  readonly brake: number;
  /** m/s, negative in reverse. */
  readonly speed: number;
  /** Sideways sliding from 0 (grip) to 1; 0.5 and more is a full skid. */
  readonly slip: number;
}

/** Below this speed (m/s) a pulled handbrake does not skid. */
const SKID_SPEED = 0.5;
const HANDBRAKE_SLIP = 0.6;

/**
 * The values the sound needs. Slip is the share of the steering request that the grip cuts
 * off (see the lock in stepCar), or a handbrake skid of a moving car, whichever is larger.
 */
export function carTelemetry(
  state: CarState,
  input: CarInput,
  spec: VehicleSpec = redHatchback,
): CarTelemetry {
  const requested =
    (state.speed ** 2 * Math.tan(Math.abs(clamp(input.steer, -1, 1)) * spec.maxSteerAngle)) /
    spec.wheelBase;
  const steerSlip = requested > spec.gripLimit ? 1 - spec.gripLimit / requested : 0;
  const skid = input.handbrake && Math.abs(state.speed) >= SKID_SPEED ? HANDBRAKE_SLIP : 0;
  return {
    rpm: state.drive?.rpm ?? spec.idleRpm,
    gear: state.drive?.gear ?? 1,
    throttle: clamp(input.throttle, -1, 1),
    brake: input.brake || input.handbrake ? 1 : 0,
    speed: state.speed,
    slip: Math.max(steerSlip, skid),
  };
}

/**
 * Advance one 60 Hz tick. The caller owns the fixed-step accumulator. traction scales only the
 * engine drive force (see surfaceTraction); braking, engine braking and resistance stay.
 */
export function stepCar(
  state: CarState,
  input: CarInput,
  spec: VehicleSpec = redHatchback,
  traction = 1,
  pull = 0,
  slipAngle = 0,
): CarState {
  const brake = input.handbrake ? spec.handbrakeDecel : spec.brakeDecel;
  const braking = input.brake || input.handbrake;
  const throttle = clamp(input.throttle, -1, 1);
  const before: DriveState = state.drive ?? {
    gear: 1,
    gearTime: 0,
    shiftTime: 0,
    rpm: spec.idleRpm,
    braking: false,
  };
  const { gear, gearTime, shiftTime } = selectGear(before, state.speed, throttle, braking, spec);
  const gas = gear > 0 ? Math.max(0, throttle) : Math.max(0, -throttle);
  const rpm = engineRpm(state.speed, gear, gas, spec);
  const speed = braking
    ? approach(state.speed, 0, brake * CAR_STEP_SECONDS)
    : driveSpeed(state.speed, gear, gas, rpm, shiftTime > 0, spec, traction);
  const drive: DriveState = {
    gear,
    // Capped: only "held long enough" matters, so a parked car keeps one state.
    gearTime: Math.min(gearTime + CAR_STEP_SECONDS, spec.minGearTime),
    shiftTime: Math.max(0, shiftTime - CAR_STEP_SECONDS),
    rpm,
    // Lit only while the service brake slows the car; a stopped car is dark.
    braking: input.brake && speed !== 0,
  };
  const movingTime = braking
    ? Math.min(CAR_STEP_SECONDS, Math.abs(state.speed) / brake)
    : CAR_STEP_SECONDS;
  const distance = ((state.speed + speed) / 2) * movingTime;

  const speedSquared = Math.max(state.speed ** 2, speed ** 2);
  const gripAngle = Math.atan((spec.gripLimit * spec.wheelBase) / speedSquared);
  const lock = Math.min(spec.maxSteerAngle, gripAngle);
  const target = clamp(input.steer, -1, 1) * lock;
  const rate = Math.min(
    spec.steerSpeed,
    spec.steerEase * Math.abs(target - state.steerAngle) + spec.steerSettle,
  );
  const steerAngle = clamp(
    approach(state.steerAngle, target, rate * CAR_STEP_SECONDS),
    -lock,
    lock,
  );

  // The bicycle model turns about the rear axle: move that axle along its arc,
  // then put the footprint centre back ahead of it.
  const yaw = (distance * Math.tan(steerAngle + pull)) / spec.wheelBase;
  const middleHeading = state.heading + yaw / 2 - slipAngle;
  const chord = yaw === 0 ? distance : distance * (Math.sin(yaw / 2) / (yaw / 2));
  const heading = state.heading + yaw;
  const rearX =
    state.x - spec.rearAxleOffset * Math.sin(state.heading) + chord * Math.sin(middleHeading);
  const rearZ =
    state.z - spec.rearAxleOffset * Math.cos(state.heading) + chord * Math.cos(middleHeading);
  return {
    x: rearX + spec.rearAxleOffset * Math.sin(heading),
    z: rearZ + spec.rearAxleOffset * Math.cos(heading),
    heading,
    speed,
    steerAngle,
    drive,
  };
}
