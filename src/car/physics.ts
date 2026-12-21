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
  /** Signed longitudinal speed, positive forwards. */
  readonly speed: number;
  /** Driver's steering command, before speed sensitivity and wheel pull. */
  readonly steerAngle: number;
  readonly tyres?: TyreState;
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
  /** Largest sliding fraction of the front and rear tyres, from 0 to 1. */
  readonly slip: number;
  /** Longitudinal slip under braking, scaled to the threshold for peak brake force. */
  readonly brakeSlip: number;
  readonly surface: RoadSurface;
}

export interface TyreState {
  readonly yawRate: number;
  readonly lateralAccel: number;
  /** Signed angle from the direction of travel to the car heading. */
  readonly slipAngle: number;
  readonly frontSlip: number;
  readonly rearSlip: number;
  readonly rearLocked: boolean;
  readonly brakeSlip?: number;
  readonly roadSteer: number;
}

const PARKING_SPEED = 4;
const LOCK_SPEED = 0.5;
const TYRE_STEPS = 4;
const SLIDING_GRIP = 0.8;

export function carTelemetry(
  state: CarState,
  input: CarInput,
  spec: VehicleSpec = redHatchback,
  surface: RoadSurface = "carriageway",
): CarTelemetry {
  const moving = Math.abs(state.speed) >= LOCK_SPEED;
  const { frontSlip = 0, rearSlip = 0, rearLocked = false } = state.tyres ?? {};
  return {
    rpm: state.drive?.rpm ?? spec.idleRpm,
    gear: state.drive?.gear ?? 1,
    throttle: clamp(input.throttle, -1, 1),
    brake: input.brake || input.handbrake ? 1 : 0,
    speed: state.speed,
    slip: moving
      ? Math.max(
          Math.min(1, Math.max(Math.abs(frontSlip), Math.abs(rearSlip)) / 0.5),
          Number(rearLocked),
        )
      : 0,
    brakeSlip: moving ? Math.max(state.tyres?.brakeSlip ?? 0, Number(rearLocked)) : 0,
    surface,
  };
}

/** Quadratic rise to the peak, then a short fall to sliding grip. */
export function tyreForce(slip: number, peakSlip: number, peakForce: number): number {
  const share = Math.abs(slip) / peakSlip;
  const grip = share <= 1 ? share * (2 - share) : Math.max(SLIDING_GRIP, 1 - 0.1 * (share - 1));
  return Math.sign(slip) * grip * peakForce;
}

type PlanarMotion = Pick<CarState, "x" | "z" | "heading"> & { tyres: TyreState };

/** Integrate the lateral forces at the front and rear axle in the car's frame. */
function corner(
  state: CarState,
  speed: number,
  dt: number,
  steer: number,
  rearLocked: boolean,
  grip: number,
  spec: VehicleSpec,
): PlanarMotion {
  const rear = spec.rearAxleOffset;
  const front = spec.wheelBase - rear;
  const maxAccel = spec.gripLimit * grip;
  const rearShare = front / spec.wheelBase;
  const step = dt / TYRE_STEPS;
  let { x, z, heading } = state;
  let { slipAngle = 0, yawRate = 0 } = state.tyres ?? {};
  let frontSlip = 0;
  let rearSlip = 0;
  let lateralAccel = 0;
  for (let tick = 0; tick < TYRE_STEPS; tick++) {
    const forwardSpeed = Math.max(LOCK_SPEED, speed * Math.cos(slipAngle));
    const lateralSpeed = 0 - speed * Math.sin(slipAngle);
    frontSlip = steer - Math.atan2(lateralSpeed + front * yawRate, forwardSpeed);
    rearSlip = 0 - Math.atan2(lateralSpeed - rear * yawRate, forwardSpeed);
    const frontAccel = tyreForce(frontSlip, spec.frontPeakSlip, maxAccel * (1 - rearShare));
    // A locked contact patch slides along its combined forward and sideways velocity.
    const rearAccel = rearLocked
      ? maxAccel * rearShare * SLIDING_GRIP * Math.sin(rearSlip)
      : tyreForce(rearSlip, spec.rearPeakSlip, maxAccel * rearShare);
    lateralAccel = frontAccel + rearAccel;
    yawRate += ((front * frontAccel - rear * rearAccel) / spec.yawRadius ** 2) * step;
    // Rotate the velocity towards the side force, then express it in the turning car frame.
    // The longitudinal step supplies its magnitude, so a slide cannot create extra travel.
    const velocityTurn = ((lateralAccel * Math.cos(slipAngle)) / speed) * step;
    const middle = heading - slipAngle + velocityTurn / 2;
    x += speed * Math.sin(middle) * step;
    z += speed * Math.cos(middle) * step;
    slipAngle = clamp(slipAngle + yawRate * step - velocityTurn, -Math.PI / 2, Math.PI / 2);
    heading += yawRate * step;
  }
  return {
    x,
    z,
    heading,
    tyres: {
      yawRate,
      lateralAccel,
      slipAngle,
      frontSlip,
      rearSlip,
      rearLocked,
      roadSteer: steer,
    },
  };
}

/** At parking speeds, let the rear axle roll along its heading. This also handles reverse. */
function park(
  state: CarState,
  distance: number,
  roadSteer: number,
  rearLocked: boolean,
  spec: VehicleSpec,
): PlanarMotion {
  const yaw = (distance * Math.tan(roadSteer)) / spec.wheelBase;
  const middle = state.heading + yaw / 2;
  const chord = yaw === 0 ? distance : distance * (Math.sin(yaw / 2) / (yaw / 2));
  const heading = state.heading + yaw;
  const rearX = state.x - spec.rearAxleOffset * Math.sin(state.heading) + chord * Math.sin(middle);
  const rearZ = state.z - spec.rearAxleOffset * Math.cos(state.heading) + chord * Math.cos(middle);
  return {
    x: rearX + spec.rearAxleOffset * Math.sin(heading),
    z: rearZ + spec.rearAxleOffset * Math.cos(heading),
    heading,
    tyres: {
      yawRate: 0,
      lateralAccel: 0,
      slipAngle: 0,
      frontSlip: 0,
      rearSlip: 0,
      rearLocked,
      roadSteer,
    },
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
  grip = 1,
): CarState {
  const serviceBrake =
    spec.brakeDecel +
    (spec.peakBrakeDecel - spec.brakeDecel) * clamp((Math.abs(state.speed) * 3.6 - 60) / 15, 0, 1);
  const slipAngle = state.tyres?.slipAngle ?? 0;
  // Keep the quick straight-line and parking stop. A handbrake turn leaves front grip to steer.
  const turning = input.steer !== 0 || Math.abs(slipAngle) > 0.08;
  const rearOnly = input.handbrake && !input.brake && turning && state.speed > PARKING_SPEED;
  const brake = rearOnly
    ? spec.lockedRearDecel
    : input.handbrake
      ? spec.handbrakeDecel
      : serviceBrake;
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

  const average = (state.speed + speed) / 2;
  const sensitivity = Math.min(1, 0.06 / spec.maxSteerAngle + 58 / Math.max(average ** 2, 1));
  const target = clamp(input.steer, -1, 1) * spec.maxSteerAngle;
  const rate = Math.min(
    spec.steerSpeed / sensitivity,
    (spec.steerEase * Math.abs(target - state.steerAngle) + spec.steerSettle) / sensitivity,
  );
  const steerAngle = approach(state.steerAngle, target, rate * CAR_STEP_SECONDS);

  // Apply the pull before speed sensitivity so opposite steering always has room to cancel it.
  // Give opposite lock more travel to point the front tyres along a developing slide.
  const catchShare =
    steerAngle * slipAngle < 0 ? clamp((Math.abs(slipAngle) - 0.08) / 0.16, 0, 1) : 0;
  const roadSteer = (steerAngle + pull) * (sensitivity + (1 - sensitivity) * catchShare);
  const rearLocked = input.handbrake && Math.abs(speed) >= LOCK_SPEED;
  const motion =
    average <= PARKING_SPEED
      ? park(state, distance, roadSteer, rearLocked, spec)
      : corner(state, average, movingTime, roadSteer, rearLocked, grip, spec);
  // Invert the rising part of the tyre curve at the requested braking force.
  const brakeDemand =
    braking && Math.abs(speed) >= LOCK_SPEED
      ? Math.abs(speed - state.speed) / (CAR_STEP_SECONDS * GRAVITY * grip)
      : 0;
  const brakeSlip = 1 - Math.sqrt(1 - Math.min(1, brakeDemand));
  return { ...motion, tyres: { ...motion.tyres, brakeSlip }, speed, steerAngle, drive };
}
