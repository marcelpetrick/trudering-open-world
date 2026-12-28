// SPDX-License-Identifier: GPL-3.0-or-later
import type { RoadSurface } from "../roads/height";
import { BOOST, boostedAcceleration } from "./boost";
import type { Flight } from "./flight";
import { redHatchback } from "./spec";
import type { Tracks, VehicleSpec } from "./spec";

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
  /** REQ-067: only while the car is in the air. */
  readonly flight?: Flight;
}

export interface CarInput {
  /** Gas pedal from -1 (reverse) to 1. Against the direction of travel it is not a brake. */
  readonly throttle: number;
  readonly steer: number;
  readonly brake: boolean;
  readonly handbrake: boolean;
  /** REQ-085: five times the acceleration on the gas in a forward gear (see boost.ts). */
  readonly boost?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** A pedal or steering command from -1 to 1; a value that is not a number counts as 0. */
function command(value: number): number {
  return Number.isNaN(value) ? 0 : clamp(value, -1, 1);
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
  let lowRpm = -Infinity;
  let lowTorque = curve[0]?.[1] ?? 0;
  for (const [highRpm, highTorque] of curve) {
    if (rpm <= highRpm) {
      if (lowRpm === -Infinity) return highTorque;
      return lowTorque + ((highTorque - lowTorque) * (rpm - lowRpm)) / (highRpm - lowRpm);
    }
    lowRpm = highRpm;
    lowTorque = highTorque;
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
  const downshift =
    gas < GAS || braking
      ? spec.downshiftCoastRpm
      : spec.downshiftDriveRpm + (spec.kickdownRpm - spec.downshiftDriveRpm) * gas;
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
export function surfaceTraction(surface: RoadSurface, spec: VehicleSpec = redHatchback): number {
  return spec.ground[surface].drive;
}

/** Slopes up to this one (4 %) are not felt; from the second one on the whole weight pulls. */
const SLOPE_FELT = 0.04;
const SLOPE_FULL = 0.08;

/**
 * Pull of the weight against the direction the vehicle faces, in m/s², on a slope (rise by run,
 * positive uphill). The streets are flatter than 4 %, so they drive like flat ones (A-58).
 */
export function gradeForce(slope: number): number {
  const felt = clamp((Math.abs(slope) - SLOPE_FELT) / (SLOPE_FULL - SLOPE_FELT), 0, 1);
  return felt === 0 ? 0 : (felt * GRAVITY * slope) / Math.hypot(1, slope);
}

/** Share of the side grip on a kind of ground. */
export function surfaceGrip(surface: RoadSurface, spec: VehicleSpec = redHatchback): number {
  return spec.ground[surface].grip;
}

/**
 * Speed after one tick of engine, resistances and engine braking. `boostLimit` is the largest
 * acceleration of a boost; undefined without one.
 */
function driveSpeed(
  speed: number,
  gear: number,
  gas: number,
  rpm: number,
  shifting: boolean,
  spec: VehicleSpec,
  traction: number,
  slope: number,
  boostLimit: number | undefined,
): number {
  const perTorque = (totalRatio(gear, spec) * spec.efficiency) / spec.wheelRadius;
  const direction = gear < 0 ? -1 : 1;
  const { maxSpeed, boostSpeed } = spec;
  const boosting = boostLimit !== undefined;
  // Faster than a rider pedals: only the boost drives, as hard as at the top speed.
  const beyond = boostSpeed !== undefined && speed > maxSpeed;
  let force = 0;
  if (shifting) {
    force = 0;
  } else if (gas > 0) {
    const pace = beyond ? wheelRpm(maxSpeed, gear, spec) : rpm;
    force = engineTorque(pace, spec.torqueCurve) * gas * perTorque * traction;
    if (beyond ? !boosting : wheelRpm(speed, gear, spec) >= spec.redlineRpm) force = 0;
    force *= direction;
  } else if (Math.abs(speed) > CRAWL) {
    force = -Math.sign(speed) * rpm * spec.engineBrakeTorquePerRpm * perTorque;
  }
  const heading = Math.sign(speed);
  const resistance =
    heading *
    (0.5 * AIR_DENSITY * spec.dragArea * speed ** 2 + spec.rollingCoeff * spec.mass * GRAVITY);
  const grade = gradeForce(slope) * spec.mass;
  // The spinning parts weigh most in first gear.
  const spin = totalRatio(gear, spec) / totalRatio(1, spec);
  const moved = spec.mass * (1 + (spec.inertia - 1) * spin ** 2);
  let push = force - resistance;
  if (boosting) push = boostedAcceleration(push / moved, boostLimit) * moved;
  // At rest the automatic gearbox and the brakes hold the car on a slope that it cannot climb.
  if (heading === 0 && push * direction <= Math.max(0, grade * direction)) return 0;
  const next = speed + ((push - grade) / moved) * CAR_STEP_SECONDS;
  // Resistances, engine braking and a slope stop the car; they never reverse it.
  const pushing = grade === 0 && force !== 0 && Math.sign(force) !== -heading;
  const crossed = heading !== 0 && Math.sign(next) !== heading && !pushing;
  // After a spin the car may slide backwards faster than the reverse gear drives it.
  return clamp(
    crossed ? 0 : next,
    Math.min(-spec.reverseMaxSpeed, speed),
    Math.max(boosting ? (boostSpeed ?? maxSpeed) : maxSpeed, speed),
  );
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
  /** The wheels touch nothing (REQ-067). */
  readonly airborne?: true;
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
  /** Share of the weight that braking has moved to the front axle; negative on the gas. */
  readonly loadShift?: number;
  /**
   * REQ-066: how loose the tail is, up to 1, after the handbrake in a turn at speed. It is not
   * there when the tail grips, so driving without the handbrake never sees it.
   */
  readonly loose?: number;
}

/** Up to this speed (m/s) a car that does not slide rolls exactly where its wheels point. */
const PARKING_SPEED = 2;
/** The handbrake only turns the car above this speed (m/s); below it stops the car. */
const HANDBRAKE_TURN_SPEED = 4;
const LOCK_SPEED = 0.5;
const TYRE_STEPS = 4;
/** Sideways motion (m/s) at the tyres that still counts as rolling at parking speed. */
const ROLLING_SLIP = 0.4;
/** A car that moves this little sideways (m/s, rad/s) runs straight again. */
const SETTLED = 1e-6;
/** The springs move the load to the other axle at this rate (1/s). */
const LOAD_RATE = 8;
/** Most of the weight that braking or driving moves from one axle to the other. */
const MAX_LOAD_SHIFT = 0.25;
/** In a slide the front wheels turn at most this many times as fast as the driver steers. */
const WHEEL_SWING = 2;
/**
 * Braked wheels stop turning when the rear tyres slip this many times as much as at their peak:
 * from the first value on they lock step by step, and from the second one on fully.
 */
const LOCKING = 2;
const LOCKED = 4;
/** The handbrake breaks the tail loose, and gas holds it so, above this speed (m/s). */
const DRIFT_SPEED = 7;
/** Least gas and least opposite steering that hold a slide, and the slip angle (rad) where it ends. */
const DRIFT_GAS = 0.3;
const DRIFT_STEER = 0.1;
const DRIFT_END = 0.09;
/** How strongly gas and steering turn a loose car to the slip angle they ask for, in 1/s². */
const DRIFT_HOLD = 14;
/** How strongly it straightens when the player lets go of the slide, in 1/s². */
const DRIFT_CATCH = 8;
/** In a held slide the front wheels point this far (rad) into the bend from the path of the car. */
const DRIFT_PULL = 0.12;
/** Share of the drive force that a held slide leaves; the rest spins the wheels. */
const DRIFT_DRIVE = 0.6;
/** A boost in a held slide gets this share of the grip; more would load the tail until it grips. */
const DRIFT_BOOST = 0.4;
/** Beyond the first slip angle (rad) this gets weaker, and from the second one on the car spins. */
const SPIN_BEGINS = 1.2;
const SPINS = 1.5;
/** A loose tail grips again at this rate (1/s). */
const DRIFT_FADE = 1.2;
/** Throttle that a tank needs to turn on the spot, for the engine speed. */
const TURN_EFFORT = 0.6;
/** Below this grip the tyre maths would divide by almost nothing. */
const MIN_GRIP = 0.05;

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
    ...(state.flight && { airborne: true }),
  };
}

/** Quadratic rise to the peak, then a short fall to sliding grip. */
export function tyreForce(
  slip: number,
  peakSlip: number,
  peakForce: number,
  slidingGrip = redHatchback.slidingGrip,
): number {
  const share = Math.abs(slip) / peakSlip;
  const grip = share <= 1 ? share * (2 - share) : Math.max(slidingGrip, 1 - 0.1 * (share - 1));
  return Math.sign(slip) * grip * peakForce;
}

/** Side grip left at a tyre that already uses `force` of its `limit` along its rolling direction. */
function sideShare(force: number, limit: number): number {
  return Math.sqrt(1 - Math.min(1, Math.abs(force) / limit) ** 2);
}

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };
/** The new state while the step still fills it in. */
type Moved = Omit<Mutable<CarState>, "tyres"> & { tyres: Mutable<TyreState> };

/** Forces and pedals of one tick, per kg of car (m/s²). One object is reused, so a step makes none. */
const tick = {
  roadSteer: 0,
  /** Acceleration along the car from the pedals and the resistances. */
  along: 0,
  /** Brake deceleration on all wheels, or 0. */
  brake: 0,
  /** The service brake is pressed: in a deep slide its wheels lock. */
  service: false,
  /** The rear wheels are locked, and they alone slow the car. */
  rearOnly: false,
  rearLocked: false,
  /** The boost drives both axles by the load on them (REQ-085). */
  boosting: false,
  grip: 1,
  loadShift: 0,
  /**
   * REQ-066: how loose the tail is, the slip angle that the car turns to and how strongly (0: not
   * at all), the damping on the handbrake, and the angle of the front wheels off the path.
   */
  loose: 0,
  aim: 0,
  hold: 0,
  calm: 0,
  /** Undefined unless the player holds the slide. */
  pull: undefined as number | undefined,
};

/** Integrate the tyre forces at the front and rear axle in the car's frame. */
function corner(state: CarState, spec: VehicleSpec): Moved {
  const { roadSteer, along, brake, service, rearOnly, rearLocked, grip, loadShift } = tick;
  const { boosting, loose, aim, hold, calm } = tick;
  const rear = spec.rearAxleOffset;
  const front = spec.wheelBase - rear;
  const frontShare = rear / spec.wheelBase + loadShift;
  const rearShare = 1 - frontShare;
  // A tail that the driver holds loose keeps its own share, as without boost.
  const frontDriveShare = boosting && loose < 1 ? frontShare : spec.frontDriveShare;
  const frontBraked = sideShare(brake, spec.tractionLimit);
  const rearBraked = sideShare(brake * spec.rearBrakeUse, spec.tractionLimit);
  const slideGrip = spec.gripLimit * grip * rearShare * spec.slidingGrip;
  const frontLimit = spec.tractionLimit * grip * frontShare;
  const rearLimit = spec.tractionLimit * grip * rearShare;
  // Traction control gives the driven tyres only what is left beside their side grip.
  const driveLimit =
    Math.sqrt(1 - spec.steerReserve ** 2) /
    Math.max(frontDriveShare / frontLimit, (1 - frontDriveShare) / rearLimit);
  const pedal = brake > 0 ? 0 : along * (aim === 0 ? 1 : DRIFT_DRIVE);
  const spared = Math.min(pedal, driveLimit) - pedal;
  const step = CAR_STEP_SECONDS / TYRE_STEPS;
  const stability = rearLocked ? calm : spec.stability;
  const rearHold = spec.gripLimit * (1 - loose ** 3 * (1 - (spec.drift?.grip ?? 1)));
  const cos = Math.cos(roadSteer);
  const sin = Math.sin(roadSteer);
  let { x, z, heading } = state;
  let { yawRate = 0, frontSlip = 0, rearSlip = 0 } = state.tyres ?? {};
  let vx = state.speed * Math.cos(state.tyres?.slipAngle ?? 0);
  let vy = 0 - state.speed * Math.sin(state.tyres?.slipAngle ?? 0);
  let lateralAccel = 0;
  for (let index = 0; index < TYRE_STEPS; index++) {
    const used = Math.max(
      Math.abs(frontSlip) / spec.frontPeakSlip,
      Math.abs(rearSlip) / spec.rearPeakSlip,
    );
    const drive = pedal + spared * Math.min(1, used) ** 2;
    const frontDrive = drive * frontDriveShare;
    const rearDrive = drive - frontDrive;
    const frontSide = frontBraked * Math.max(spec.steerReserve, sideShare(frontDrive, frontLimit));
    const rearSide = rearBraked * Math.max(spec.steerReserve, sideShare(rearDrive, rearLimit));

    // Motion of each contact patch along and across its wheel.
    const frontSideways = vy + front * yawRate;
    const rearSideways = vy - rear * yawRate;
    const frontRoll = Math.abs(vx * cos + frontSideways * sin);
    frontSlip = 0 - Math.atan2(frontSideways * cos - vx * sin, Math.max(LOCK_SPEED, frontRoll));
    rearSlip = 0 - Math.atan2(rearSideways, Math.max(LOCK_SPEED, Math.abs(vx)));
    const frontForce = tyreForce(
      frontSlip,
      spec.frontPeakSlip,
      spec.gripLimit * spec.frontGrip * grip * frontShare * frontSide,
      spec.slidingGrip,
    );
    let rearForce = tyreForce(
      rearSlip,
      spec.rearPeakSlip,
      rearHold * grip * rearShare * rearSide,
      spec.slidingGrip,
    );
    // In a deep slide the braked wheels lock. A locked tyre does not steer or hold the car in its
    // lane: it brakes against the whole velocity of its contact patch, along and across the car.
    const deep = (Math.abs(rearSlip) / spec.rearPeakSlip - LOCKING) / (LOCKED - LOCKING);
    const locked = service ? clamp(deep, 0, 1) : 0;
    const frontLock = brake * locked * frontShare;
    const rearLock = rearLocked ? 0 : brake * locked * rearShare;
    const frontPull = frontLock / Math.max(LOCK_SPEED, Math.hypot(vx, frontSideways));
    const rearPull = rearLock / Math.max(LOCK_SPEED, Math.hypot(vx, rearSideways));
    let rearDrag = 0;
    if (rearLocked) {
      // A locked contact patch slides against its whole velocity, along and across the car.
      const patchSpeed = Math.max(LOCK_SPEED, Math.hypot(vx, rearSideways));
      rearForce = (-slideGrip * rearSideways) / patchSpeed;
      if (rearOnly) rearDrag = (-slideGrip * vx) / patchSpeed;
    } else {
      rearForce = rearForce * (1 - locked) - rearPull * rearSideways;
    }
    const frontRolling = frontForce * (1 - locked);

    const frontAcross = frontRolling * cos + frontDrive * sin - frontPull * frontSideways;
    lateralAccel = frontAcross + rearForce;
    const rollingBrake = brake - frontLock - rearLock;
    const pedals = brake > 0 ? approach(vx, 0, rollingBrake * step) - vx : drive * step;
    const drag = rearDrag - (frontPull + rearPull) * vx;
    const dvx = pedals + (drag - frontRolling * sin - frontDrive * (1 - cos)) * step;
    const dvy = lateralAccel * step;
    // Stability control: brake the turn of the car against its path, so a slide builds up slowly
    // and does not swing over to the other side. The handbrake switches it off.
    const path = (vx * dvy - vy * dvx) / Math.max(PARKING_SPEED ** 2, vx ** 2 + vy ** 2);
    const swing = yawRate * step - path;
    const meanX = vx + dvx / 2;
    const meanY = vy + dvy / 2;
    x += (meanX * Math.sin(heading) + meanY * Math.cos(heading)) * step;
    z += (meanX * Math.cos(heading) - meanY * Math.sin(heading)) * step;
    yawRate +=
      ((front * frontAcross - rear * rearForce) / spec.yawRadius ** 2) * step - stability * swing;
    if (hold !== 0) {
      const slip = 0 - Math.atan2(vy, vx);
      const room = clamp((SPINS - Math.abs(slip)) / (SPINS - SPIN_BEGINS), 0, 1);
      yawRate += hold * room * (aim - slip) * step;
    }
    // The car turns under its velocity: the turn moves speed between vx and vy and adds none.
    const turn = yawRate * step;
    const turnedX = (vx + dvx) * Math.cos(turn) + (vy + dvy) * Math.sin(turn);
    vy = (vy + dvy) * Math.cos(turn) - (vx + dvx) * Math.sin(turn);
    vx = turnedX;
    heading += turn;
  }
  if (roadSteer === 0 && Math.abs(vy) < SETTLED && Math.abs(yawRate) < SETTLED) vy = yawRate = 0;
  const direction = vx < 0 ? -1 : 1;
  return {
    x,
    z,
    heading,
    speed: direction * Math.hypot(vx, vy),
    steerAngle: state.steerAngle,
    tyres: {
      yawRate,
      lateralAccel,
      slipAngle: Math.atan2(0 - vy * direction, Math.abs(vx)),
      frontSlip,
      rearSlip,
      rearLocked,
      roadSteer,
      loadShift,
    },
  };
}

/** The slip angle at the car centre when both axles roll without sliding. */
function rollingAngle(roadSteer: number, spec: VehicleSpec): number {
  return 0 - Math.atan((spec.rearAxleOffset * Math.tan(roadSteer)) / spec.wheelBase);
}

/** The rear axle rolls along its heading: straight on, and at parking speed in either direction. */
function park(state: CarState, speed: number, distance: number, spec: VehicleSpec): Moved {
  const { roadSteer, rearLocked, loadShift } = tick;
  const slipAngle = rollingAngle(roadSteer, spec);
  const curve = (Math.cos(slipAngle) * Math.tan(roadSteer)) / spec.wheelBase;
  const yaw = distance * curve;
  const middle = state.heading + yaw / 2;
  const heading = state.heading + yaw;
  const rear = spec.rearAxleOffset;
  // The rear axle rolls a little less far than the car centre, along a chord of its circle.
  const rolled = distance * Math.cos(slipAngle);
  const chord = yaw === 0 ? rolled : rolled * (Math.sin(yaw / 2) / (yaw / 2));
  const rearX = state.x - rear * Math.sin(state.heading) + chord * Math.sin(middle);
  const rearZ = state.z - rear * Math.cos(state.heading) + chord * Math.cos(middle);
  return {
    x: rearX + rear * Math.sin(heading),
    z: rearZ + rear * Math.cos(heading),
    heading,
    speed,
    steerAngle: state.steerAngle,
    // The motion of the turn goes on without a jump when the tyre model takes over.
    tyres: {
      yawRate: speed * curve,
      lateralAccel: speed ** 2 * curve,
      slipAngle: speed === 0 ? 0 : slipAngle,
      frontSlip: 0,
      rearSlip: 0,
      rearLocked,
      roadSteer,
      loadShift: speed === 0 ? 0 : loadShift,
    },
  };
}

/** True when the car rolls where its wheels point, so that no tyre has to slide. */
function rolls(state: CarState, spec: VehicleSpec): boolean {
  const { speed, tyres } = state;
  const yawRate = tyres?.yawRate ?? 0;
  const slipAngle = tyres?.slipAngle ?? 0;
  if (tick.roadSteer === 0 && yawRate === 0 && slipAngle === 0) return true;
  if (Math.abs(speed) > PARKING_SPEED) return false;
  if (!tyres || Math.abs(speed) <= CRAWL) return true;
  const angle = rollingAngle(tick.roadSteer, spec);
  const turn = (speed * Math.cos(angle) * Math.tan(tick.roadSteer)) / spec.wheelBase;
  const sideways = speed * (Math.sin(slipAngle) - Math.sin(angle));
  return Math.abs(sideways) + spec.rearAxleOffset * Math.abs(yawRate - turn) < ROLLING_SLIP;
}

/**
 * REQ-066: sets how loose the tail is in this tick. The handbrake in a turn breaks it loose. Gas
 * and opposite steering keep it so and choose the slip angle; without them it grips again.
 */
function loosen(state: CarState, steer: number, gas: number, spec: VehicleSpec): void {
  const { speed, tyres } = state;
  const { drift } = spec;
  tick.loose = tick.aim = tick.hold = tick.calm = 0;
  tick.pull = undefined;
  if (!drift) return;
  if (tick.rearOnly && steer !== 0) {
    if (speed > DRIFT_SPEED) tick.loose = 1;
    tick.calm = drift.calm * (1 - Math.abs(steer));
    return;
  }
  if (!tyres?.loose) return;
  const { loose: before, slipAngle } = tyres;
  const against = 0 - steer * Math.sign(slipAngle);
  const sliding = speed > DRIFT_SPEED && Math.abs(slipAngle) > DRIFT_END && !tick.rearLocked;
  if (sliding && tick.brake === 0 && gas >= DRIFT_GAS && against >= DRIFT_STEER) {
    const angle = drift.deep + (drift.shallow - drift.deep) * against;
    tick.loose = 1;
    tick.hold = DRIFT_HOLD;
    tick.aim = Math.sign(slipAngle) * angle * (1 + drift.softer * (1 - tick.grip));
    tick.pull = Math.sign(slipAngle) * DRIFT_PULL - slipAngle;
  } else {
    tick.loose = Math.max(0, before - DRIFT_FADE * CAR_STEP_SECONDS);
    // Full opposite steering does half of it with the front tyres.
    if (!tick.rearLocked && against >= 0) tick.hold = DRIFT_CATCH * (1 - against / 2);
  }
}

/** The angle of the front wheels on the road for a steering command (steer) at this speed. */
function steerOnRoad(state: CarState, steer: number, pull: number, spec: VehicleSpec): number {
  const { speed } = state;
  const lock = (spec.wheelBase * spec.steerAccel) / Math.max(speed ** 2, 1) + spec.steerSlip;
  const share = Math.min(1, lock / spec.maxSteerAngle);
  // The pull comes before the speed share, so opposite steering always has room to cancel it.
  const wanted = (steer + pull) * share;
  // The front wheels follow the path of a sliding car by themselves, as their caster makes them do.
  const slip = tick.rearLocked || speed < 0 ? 0 : (state.tyres?.slipAngle ?? 0);
  const slide = slip * clamp(Math.abs(slip) / spec.slideFree - 1, 0, 1);
  const limit = spec.maxSteerAngle + Math.abs(pull);
  const target = clamp(tick.pull ?? wanted - spec.counterSteer * slide, -limit, limit);
  // The wheels take a moment to swing over when a slide begins or the handbrake lets go.
  const swing = WHEEL_SWING * spec.steerSpeed * CAR_STEP_SECONDS;
  return approach(state.tyres?.roadSteer ?? target, target, swing);
}

/**
 * A tracked hull: the tracks run at different speeds, so it turns towards the steered side also
 * at rest and in reverse. The turn costs speed, and the tracks never slide.
 */
function crawl(state: CarState, speed: number, steer: number, tracks: Tracks): Moved {
  const most = Math.min(tracks.turnRate, tracks.sideAccel / Math.max(Math.abs(speed), 1));
  const yawRate = approach(
    state.tyres?.yawRate ?? 0,
    steer * most,
    tracks.turnAccel * CAR_STEP_SECONDS,
  );
  const share = Math.abs(yawRate) / tracks.turnRate;
  const drag = tracks.drag * share * Math.min(1, Math.abs(speed) / PARKING_SPEED);
  const slowed = approach(speed, 0, drag * CAR_STEP_SECONDS);
  const turn = yawRate * CAR_STEP_SECONDS;
  const middle = state.heading + turn / 2;
  const distance = ((state.speed + slowed) / 2) * CAR_STEP_SECONDS;
  return {
    x: state.x + distance * Math.sin(middle),
    z: state.z + distance * Math.cos(middle),
    heading: state.heading + turn,
    speed: slowed,
    steerAngle: state.steerAngle,
    tyres: {
      yawRate,
      lateralAccel: slowed * yawRate,
      slipAngle: 0,
      frontSlip: 0,
      rearSlip: 0,
      rearLocked: false,
      roadSteer: 0,
      loadShift: 0,
    },
  };
}

/**
 * Advance one 60 Hz tick. The caller owns the fixed-step accumulator. traction scales only the
 * engine drive force (see surfaceTraction) and grip only the side forces (see surfaceGrip);
 * braking, engine braking and resistance stay. slope is the rise of the ground by its run along
 * the vehicle, positive uphill (see gradeForce). The state returned is new. Apart from it a tick
 * allocates nothing, except the drive state on the first tick and at a gear change.
 */
export function stepCar(
  state: CarState,
  input: CarInput,
  spec: VehicleSpec = redHatchback,
  traction = 1,
  pull = 0,
  grip = 1,
  slope = 0,
): CarState {
  const throttle = command(input.throttle);
  const steer = command(input.steer);
  const slipAngle = state.tyres?.slipAngle ?? 0;
  // Keep the quick straight-line and parking stop. A handbrake turn leaves front grip to steer.
  const turning = steer !== 0 || Math.abs(slipAngle) > spec.slideFree;
  const rearOnly =
    input.handbrake && !input.brake && turning && Math.abs(state.speed) > HANDBRAKE_TURN_SPEED;
  const brake = input.handbrake ? spec.handbrakeDecel : spec.brakeDecel;
  const braking = input.brake || input.handbrake;
  const before: DriveState = state.drive ?? {
    gear: 1,
    gearTime: 0,
    shiftTime: 0,
    rpm: spec.idleRpm,
    braking: false,
  };
  const { gear, gearTime, shiftTime } = selectGear(before, state.speed, throttle, braking, spec);
  const gas = gear > 0 ? Math.max(0, throttle) : Math.max(0, -throttle);
  // The engine of a tank also works for the turn.
  const rpm = engineRpm(
    state.speed,
    gear,
    spec.tracks ? Math.max(gas, TURN_EFFORT * Math.abs(steer)) : gas,
    spec,
  );

  const target = steer * spec.maxSteerAngle;
  const rate = Math.min(
    spec.steerSpeed,
    spec.steerEase * Math.abs(target - state.steerAngle) + spec.steerSettle,
  );
  const steerAngle = approach(state.steerAngle, target, rate * CAR_STEP_SECONDS);

  tick.rearLocked = input.handbrake && Math.abs(state.speed) >= LOCK_SPEED;
  tick.boosting = input.boost === true && gear > 0 && gas >= BOOST.gas && !braking;
  tick.grip = Math.max(MIN_GRIP, grip);
  tick.rearOnly = rearOnly;
  tick.brake = braking && !rearOnly ? brake : 0;
  tick.service = input.brake;
  loosen(state, steer, gas, spec);
  tick.roadSteer = steerOnRoad(state, steerAngle, pull, spec);

  const boostGrip = tick.pull === undefined ? 1 : DRIFT_BOOST;
  // Speed along the car after the pedals and the resistances, before the tyres turn it.
  const rolling = rolls(state, spec);
  const along = rolling ? state.speed : state.speed * Math.cos(slipAngle);
  const pushed = rearOnly
    ? along
    : braking
      ? approach(along, 0, brake * CAR_STEP_SECONDS)
      : driveSpeed(
          along,
          gear,
          gas,
          rpm,
          shiftTime > 0,
          spec,
          traction,
          slope,
          tick.boosting ? spec.tractionLimit * tick.grip * boostGrip : undefined,
        );
  tick.along = (pushed - along) / CAR_STEP_SECONDS;
  const shift = (0 - tick.along * spec.massHeight) / (spec.wheelBase * GRAVITY);
  const loadShift = state.tyres?.loadShift ?? 0;
  tick.loadShift = clamp(
    loadShift + (shift - loadShift) * LOAD_RATE * CAR_STEP_SECONDS,
    -MAX_LOAD_SHIFT,
    MAX_LOAD_SHIFT,
  );

  let moved: Moved;
  if (spec.tracks) {
    // The handbrake holds both tracks.
    const turned = input.handbrake ? 0 : (steerAngle + pull) / spec.maxSteerAngle;
    moved = crawl(state, pushed, turned, spec.tracks);
  } else if (rolling) {
    const movingTime = braking
      ? Math.min(CAR_STEP_SECONDS, Math.abs(along) / brake)
      : CAR_STEP_SECONDS;
    moved = park(state, pushed, ((along + pushed) / 2) * movingTime, spec);
  } else {
    moved = corner(state, spec);
  }
  moved.steerAngle = steerAngle;
  if (tick.loose > 0) moved.tyres.loose = tick.loose;
  // Invert the rising part of the tyre curve at the requested braking force.
  const slowed =
    braking && Math.abs(moved.speed) >= LOCK_SPEED
      ? Math.abs(moved.speed - state.speed) / (CAR_STEP_SECONDS * spec.tractionLimit * tick.grip)
      : 0;
  moved.tyres.brakeSlip = 1 - Math.sqrt(1 - Math.min(1, slowed));
  // The gears follow a boost as much faster; else their pauses would hold the car at the red line.
  const gearStep = CAR_STEP_SECONDS * (tick.boosting ? BOOST.factor : 1);
  moved.drive = {
    gear,
    // Capped: only "held long enough" matters, so a parked car keeps one state.
    gearTime: Math.min(gearTime + gearStep, spec.minGearTime),
    shiftTime: Math.max(0, shiftTime - gearStep),
    rpm,
    // Lit only while the service brake slows the car; a stopped car is dark.
    braking: input.brake && moved.speed !== 0,
  };
  return moved;
}
