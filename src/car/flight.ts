// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-067: the jump of a vehicle over a crest or a ramp. On the ground a car has no vertical state;
 * it gets one when the ground falls away faster than the car can fall. In the air only gravity
 * counts. Pure state, one step of 1/60 s at a time.
 */
import { CAR_STEP_SECONDS, type CarInput, type CarState } from "./physics";
import { redHatchback, type VehicleSpec } from "./spec";

export type GroundAt = (x: number, z: number) => number;

/** The jump so far; a car on the ground has none. */
export interface Flight {
  /** World height of the point of the car that stands on the ground, and its upward speed (m/s). */
  readonly y: number;
  readonly climb: number;
  /** Height above the ground under it now, and the largest one of this jump. */
  readonly above: number;
  readonly top: number;
  /** Time (s) and way over the ground (m) since the take-off. */
  readonly seconds: number;
  readonly length: number;
}

export interface Landing extends Pick<Flight, "top" | "seconds" | "length"> {
  /** Speed (m/s) into the ground, against its slope. */
  readonly speed: number;
}

export const GRAVITY = 9.81;
/** Slower than this (m/s) a car does not leave the ground. */
const LEAST_SPEED = 0.5;
/** The car flies when its free path is higher than the springs reach at one of these times (s). */
const LOOK_AHEAD = [0.08, 0.16, 0.25];
/** Steepest ground that counts at the landing: a step is no slope. */
const MAX_SLOPE = 0.6;
/** The free engine reaches this share of its highest speed, at this rate (rpm/s). */
const FREE_REVS = 0.9;
const REV_RATE = 6000;

/**
 * Upward speed (m/s) of a car that has just driven here along [dx, dz]. It comes from the ground
 * behind the middle of the car, in two halves, and the flatter one counts: so a kerb is no slope.
 */
function climbAt(
  { x, z }: Pick<CarState, "x" | "z">,
  [dx, dz]: readonly [number, number],
  speed: number,
  { wheelBase }: Pick<VehicleSpec, "wheelBase">,
  groundAt: GroundAt,
): number {
  const run = wheelBase / 4;
  const middle = groundAt(x - dx * run, z - dz * run);
  const last = (groundAt(x, z) - middle) / run;
  const first = (middle - groundAt(x - 2 * dx * run, z - 2 * dz * run)) / run;
  if (last * first <= 0) return 0;
  return speed * Math.sign(last) * Math.min(Math.abs(last), Math.abs(first));
}

/** The jump that begins in the step from one pose on the ground to the next, if there is one. */
export function leaveGround(
  from: Pick<CarState, "x" | "z">,
  to: Pick<CarState, "x" | "z">,
  spec: Pick<VehicleSpec, "wheelBase" | "air">,
  groundAt: GroundAt,
): Flight | undefined {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const speed = length / CAR_STEP_SECONDS;
  if (speed < LEAST_SPEED) return undefined;
  const way = [(to.x - from.x) / length, (to.z - from.z) / length] as const;
  const ground = groundAt(from.x, from.z);
  const slope = climbAt(from, way, speed, spec, groundAt);
  const climb = slope > 0 ? spec.air.lift * slope : slope;
  /** Height of the free path above the ground after so many seconds. */
  const above = (time: number) =>
    ground +
    climb * time -
    (GRAVITY / 2) * time ** 2 -
    groundAt(from.x + way[0] * speed * time, from.z + way[1] * speed * time);
  const first = above(CAR_STEP_SECONDS);
  if (first <= 0 || !LOOK_AHEAD.some((time) => above(time) > spec.air.droop)) return undefined;
  return {
    y: first + groundAt(to.x, to.z),
    climb: climb - GRAVITY * CAR_STEP_SECONDS,
    above: first,
    top: first,
    seconds: CAR_STEP_SECONDS,
    length,
  };
}

/** The motion of the tyres in the air: nothing pushes them, and a turn of the car goes on. */
function looseTyres({ tyres }: CarState, { tracks }: VehicleSpec) {
  const yawRate = tracks ? 0 : (tyres?.yawRate ?? 0);
  return {
    yawRate,
    lateralAccel: 0,
    slipAngle: (tyres?.slipAngle ?? 0) + yawRate * CAR_STEP_SECONDS,
    frontSlip: 0,
    rearSlip: 0,
    rearLocked: false,
    roadSteer: tyres?.roadSteer ?? 0,
    loadShift: 0,
  };
}

/** One step in the air; with `landing` the car stands on the ground again. */
export function flyStep(
  car: CarState,
  input: CarInput,
  spec: VehicleSpec = redHatchback,
  groundAt: GroundAt,
): { readonly car: CarState; readonly landing?: Landing } {
  const { flight, ...rest } = car;
  const { y, climb, top, seconds, length } = flight as Flight;
  const path = car.heading - (car.tyres?.slipAngle ?? 0);
  const [dx, dz] = [Math.sin(path), Math.cos(path)];
  const x = car.x + dx * car.speed * CAR_STEP_SECONDS;
  const z = car.z + dz * car.speed * CAR_STEP_SECONDS;
  const falling = climb - GRAVITY * CAR_STEP_SECONDS;
  const height = y + ((climb + falling) / 2) * CAR_STEP_SECONDS;
  const above = height - groundAt(x, z);

  const tyres = looseTyres(car, spec);
  let { speed } = car;
  if (Math.abs(tyres.slipAngle) > Math.PI / 2) {
    // It has turned past 90° and flies backwards now, as in a spin on the ground.
    speed = -speed;
    tyres.slipAngle -= Math.sign(tyres.slipAngle) * Math.PI;
  }
  const { drive } = car;
  const revs =
    spec.idleRpm +
    Math.min(1, Math.abs(input.throttle)) * (FREE_REVS * spec.redlineRpm - spec.idleRpm);
  const rpm = drive?.rpm ?? spec.idleRpm;
  const change = REV_RATE * CAR_STEP_SECONDS;
  const moved: CarState = {
    ...rest,
    x,
    z,
    heading: car.heading + tyres.yawRate * CAR_STEP_SECONDS,
    speed,
    tyres,
    drive: {
      gear: drive?.gear ?? 1,
      gearTime: drive?.gearTime ?? 0,
      shiftTime: 0,
      rpm: rpm + Math.min(change, Math.max(-change, revs - rpm)),
      braking: false,
    },
  };
  const now = {
    top: Math.max(top, above),
    seconds: seconds + CAR_STEP_SECONDS,
    length: length + Math.abs(car.speed) * CAR_STEP_SECONDS,
  };
  if (above > 0) return { car: { ...moved, flight: { ...now, y: height, climb: falling, above } } };
  const rise = groundAt(x + dx / 2, z + dz / 2) - groundAt(x - dx / 2, z - dz / 2);
  const slope = Math.min(MAX_SLOPE, Math.max(-MAX_SLOPE, rise));
  return { car: moved, landing: { ...now, speed: Math.max(0, slope * car.speed - falling) } };
}

/** A landing faster than the springs take feels like a crash with this multiple of the rest. */
const HARSH = 3;

/** The speed (m/s) of a crash that hurts as much as this landing; 0 for a soft one. */
export function landingImpact(speed: number, { air }: Pick<VehicleSpec, "air">): number {
  return HARSH * Math.max(0, speed - air.hard);
}
