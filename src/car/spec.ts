// SPDX-License-Identifier: GPL-3.0-or-later
import type { ColourId } from "../missions/paint";
import type { RoadSurface } from "../roads/height";
import type { EngineTimbre } from "../audio/engine";
import type { HornId } from "../audio/ownHorn";
import { bicycle } from "./bicycleSpec";
import { bus } from "./busSpec";
import type { TakenType } from "./taken";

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

/** How the vehicle jumps (REQ-067). */
export interface Air {
  /** The springs push the wheels this far (m) down before they leave the ground. */
  readonly droop: number;
  /** Share of its upward speed that it keeps at the edge: a long heavy hull tips over it. */
  readonly lift: number;
  /** A landing faster than this (m/s, straight down) costs health. */
  readonly hard: number;
}

/** The chase camera behind the vehicle, in metres above the ground and from the centre. */
export interface ChaseView {
  readonly distance: number;
  readonly height: number;
  /** Height of the point it looks at. */
  readonly target: number;
  /** How fast it follows, in 1/s: a small number is a heavy camera that lags behind. */
  readonly rate: number;
}

/** Steering of a tracked vehicle: one track runs faster than the other, so it turns on the spot. */
export interface Tracks {
  /** Fastest turn at rest, in rad/s. */
  readonly turnRate: number;
  /** How fast the turn builds up and ends, in rad/s². */
  readonly turnAccel: number;
  /** Largest side acceleration in m/s²: it limits the turn at speed. */
  readonly sideAccel: number;
  /** Speed lost in a turn at the full rate, in m/s². */
  readonly drag: number;
}

/** How the vehicle slides once the handbrake has broken its tail loose (REQ-066). */
export interface Drift {
  /** Share of the rear side grip that is left while the tail is loose. */
  readonly grip: number;
  /** Slip angle that gas holds with the least and with full opposite steering. */
  readonly deep: number;
  readonly shallow: number;
  /** Soft ground makes these angles larger: by this share for all of the grip it takes away. */
  readonly softer: number;
  /** Damping (1/s) of the swing on the handbrake; full steering switches it off. */
  readonly calm: number;
}

/** What a vehicle presses into soft ground (REQ-081). */
export type Tread = "tyre" | "coarse" | "links";

/** Where its two tracks begin: so far (m) behind the middle, on each side at half of `track`. */
export interface Print {
  readonly tread: Tread;
  readonly behind: number;
}

/** These carry people whose figures and sounds come with their models. */
export type RideId = "bus" | "bicycle";
/** The models of these are not in the code of the start (src/car/lateVehicles.ts); their numbers are. */
export type LateVehicleId = "buggy" | "tank" | RideId;
export type VehicleId = "hatchback" | LateVehicleId;

/** The door of the driver: 1 is the left side and -1 the right one, and metres before the middle. */
export interface Exit {
  readonly side: 1 | -1;
  readonly along: number;
}

/**
 * Every number that makes one vehicle drive differently from another. Another vehicle needs
 * another object of this type and its own model. Distances are in metres, angles in radians, and
 * rates use seconds.
 */
export interface VehicleSpec {
  readonly id: VehicleId;
  /**
   * REQ-098: a car of the street that the player has taken. It has the seat, the keys and the words
   * of the red car, so its `id` is that one, but no place in the menu and in the stored choices.
   */
  readonly taken?: TakenType;
  /** The horn of a taken car; the police car has the siren on that key. */
  readonly horn?: HornId | "siren";
  /** How its engine sounds; without it the number of cylinders decides. */
  readonly sound?: EngineTimbre;
  /** Its paint until the player chooses one; the paint of the red car without it. */
  readonly colour?: ColourId;
  /** Without it the player gets out beside the front seats, on the left first. */
  readonly exit?: Exit;
  /** Its touch throws no car and breaks only hedges (REQ-059). */
  readonly soft?: true;
  /** Size of the collision box. */
  readonly length: number;
  readonly width: number;
  /** The highest point of the model, for the start of the airplane. */
  readonly height: number;
  readonly wheelBase: number;
  /** Distance between the left and right wheels. */
  readonly track: number;
  /** Distance from the footprint centre back to the rear axle. The centre carries the mass. */
  readonly rearAxleOffset: number;
  readonly wheelRadius: number;
  readonly print: Print;
  readonly mass: number;
  /** Height of the centre of mass: how much load moves forwards under braking. */
  readonly massHeight: number;
  /** Radius of gyration about the vertical axis. */
  readonly yawRadius: number;
  readonly suspension: Suspension;
  readonly air: Air;
  /**
   * Upward speed in m/s that a kerb gives the body for each metre that the wheels rise on average
   * (two of four climb at once), from 30 km/h on. 0 for a vehicle that does not jump.
   */
  readonly kerbHop: number;
  /** False when a kerb bends or scratches nothing. */
  readonly kerbHurts: boolean;
  readonly camera: ChaseView;
  /** True when it rolls over posts and cars at any speed and presses them flat. */
  readonly crushes: boolean;
  /** Share of the crash damage that it takes: 1 for a car, less with armour. */
  readonly damageShare: number;
  /** Set for a tracked vehicle; the tyre and steering numbers below do not count for it. */
  readonly tracks?: Tracks;
  /**
   * What the engine has to move in first gear, as a multiple of the mass: heavy wheels, tracks
   * and gears spin up too. The extra part falls with the square of the gear ratio.
   */
  readonly inertia: number;

  /** Forward speed limit in m/s. */
  readonly maxSpeed: number;
  /**
   * REQ-085: the boost takes it up to this speed (m/s). Above `maxSpeed` only the boost drives it, as
   * hard as at `maxSpeed`; after the boost it rolls back. Without one the boost ends at `maxSpeed`.
   */
  readonly boostSpeed?: number;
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
  /** Without it the tail never breaks loose. */
  readonly drift?: Drift | undefined;

  /** Drag coefficient times frontal area in m². */
  readonly dragArea: number;
  /** Rolling resistance as a fraction of the weight. */
  readonly rollingCoeff: number;
  readonly idleRpm: number;
  readonly redlineRpm: number;
  /** Cylinders of the four-stroke engine: they set the pitch of its sound. */
  readonly cylinders: number;
  /** Where smoke and fire of a damaged engine come out: ahead of the middle and above the ground. */
  readonly engineAt: { readonly ahead: number; readonly height: number };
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
  id: "hatchback",
  length: 4.1,
  width: 1.8,
  height: 1.51,
  wheelBase: 2.6,
  track: 1.56,
  rearAxleOffset: 1.3,
  wheelRadius: 0.32,
  // The rear wheels roll over the marks of the front ones.
  print: { tread: "tyre", behind: 1.3 },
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
  air: { droop: 0.18, lift: 1, hard: 8 },
  kerbHop: 0,
  kerbHurts: true,
  camera: { distance: 6, height: 3, target: 1, rate: 7 },
  crushes: false,
  damageShare: 1,
  inertia: 1,
  // 200 km/h (owner 2026-12-15).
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
  // Playful and easy to hold.
  drift: { grip: 0.8, deep: 42 * DEG, shallow: 24 * DEG, softer: 0.3, calm: 3 },
  dragArea: 0.656,
  rollingCoeff: 0.013,
  idleRpm: 900,
  redlineRpm: 6800,
  cylinders: 4,
  engineAt: { ahead: 1.3, height: 0.9 },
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

/**
 * The offroad buggy (REQ-056): a light tubular frame on long soft springs, coarse tyres and
 * all-wheel drive. Short gears end at about 110 km/h.
 */
export const buggy: VehicleSpec = {
  ...redHatchback,
  id: "buggy",
  length: 3.5,
  width: 1.9,
  height: 1.74,
  wheelBase: 2.4,
  track: 1.56,
  rearAxleOffset: 1.2,
  wheelRadius: 0.37,
  print: { tread: "coarse", behind: 1.2 },
  mass: 760,
  massHeight: 0.56,
  yawRadius: 1.0,
  suspension: {
    pitchPerAccel: 0.017,
    rollPerAccel: 0.016,
    maxPitch: 10 * DEG,
    maxRoll: 10 * DEG,
    frequency: 1.15,
    damping: 0.28,
  },
  // Long springs land softly.
  air: { droop: 0.28, lift: 1, hard: 11 },
  kerbHop: 60,
  kerbHurts: false,
  camera: { distance: 5.6, height: 2.7, target: 0.9, rate: 6 },
  // Big coarse wheels.
  inertia: 1.4,
  maxSpeed: 110 / 3.6,
  reverseMaxSpeed: 5,
  brakeDecel: 8.2,
  handbrakeDecel: 8.5,
  gripLimit: 8.2,
  frontGrip: 0.93,
  tractionLimit: 9.4,
  slidingGrip: 0.88,
  frontPeakSlip: 0.2,
  rearPeakSlip: 0.15,
  frontDriveShare: 0.4,
  ground: {
    carriageway: { drive: 1, grip: 1 },
    sidewalk: { drive: 1, grip: 0.95 },
    other: { drive: 0.95, grip: 0.85 },
  },
  maxSteerAngle: 0.6,
  steerSpeed: 3,
  steerAccel: 8.2,
  steerSlip: 0.1,
  slideFree: 0.12,
  stability: 3.5,
  // Coarse tyres: a short slide on asphalt, a long one on grass.
  drift: { grip: 0.8, deep: 28 * DEG, shallow: 16 * DEG, softer: 6, calm: 3.5 },
  // Open and square: a lot of drag for its size.
  dragArea: 1.0,
  rollingCoeff: 0.018,
  idleRpm: 950,
  redlineRpm: 6200,
  cylinders: 2,
  engineAt: { ahead: -1.3, height: 0.75 },
  // A big twin of about 66 kW (90 PS): strong from low speed.
  torqueCurve: [
    [1000, 92],
    [2000, 118],
    [3000, 128],
    [4000, 126],
    [5000, 118],
    [6200, 98],
  ],
  gearRatios: [3.6, 2.15, 1.45, 1.05],
  reverseRatio: 3.8,
  finalDrive: 4.1,
  launchRpmRise: 1700,
  shiftPause: 0.2,
  upshiftFullRpm: 5800,
  kickdownRpm: 3200,
};

/**
 * The tank (REQ-058): the size, mass and power of a modern main battle tank, about 60 t and
 * 1,100 kW. The tracks grip on every ground, and heavy running gear makes it slow to start.
 */
export const tank: VehicleSpec = {
  ...redHatchback,
  id: "tank",
  length: 7.7,
  width: 3.7,
  height: 4.31,
  // The ground contact and the distance between the middles of the tracks.
  wheelBase: 4.9,
  track: 2.8,
  rearAxleOffset: 2.45,
  // The drive sprocket.
  wheelRadius: 0.35,
  // The middle of a track runs along itself, also in a turn on the spot.
  print: { tread: "links", behind: 0 },
  mass: 60000,
  massHeight: 1.1,
  yawRadius: 2.6,
  suspension: {
    pitchPerAccel: 0.014,
    rollPerAccel: 0.006,
    maxPitch: 4 * DEG,
    maxRoll: 3 * DEG,
    frequency: 1.2,
    damping: 0.5,
  },
  air: { droop: 0.3, lift: 0.5, hard: 9 },
  kerbHurts: false,
  camera: { distance: 12, height: 5.4, target: 1.8, rate: 3.5 },
  crushes: true,
  damageShare: 0.15,
  drift: undefined,
  tracks: { turnRate: 0.66, turnAccel: 1.1, sideAccel: 3.2, drag: 1.4 },
  inertia: 2.3,
  maxSpeed: 60 / 3.6,
  reverseMaxSpeed: 25 / 3.6,
  brakeDecel: 6,
  handbrakeDecel: 6,
  ground: {
    carriageway: { drive: 1, grip: 1 },
    sidewalk: { drive: 1, grip: 1 },
    other: { drive: 0.9, grip: 1 },
  },
  maxSteerAngle: 1,
  steerSpeed: 4,
  dragArea: 7,
  rollingCoeff: 0.035,
  idleRpm: 700,
  redlineRpm: 2600,
  cylinders: 12,
  engineAt: { ahead: -2.8, height: 1.8 },
  torqueCurve: [
    [700, 3300],
    [1300, 4700],
    [1700, 4650],
    [2200, 4400],
    [2600, 3900],
  ],
  gearRatios: [6.4, 3.3, 1.75, 1],
  reverseRatio: 4.4,
  finalDrive: 5.6,
  efficiency: 0.72,
  launchRpmRise: 900,
  engineBrakeTorquePerRpm: 1 / 5,
  shiftPause: 0.35,
  minGearTime: 1,
  upshiftLightRpm: 1500,
  upshiftFullRpm: 2400,
  downshiftDriveRpm: 1000,
  kickdownRpm: 1250,
  downshiftCoastRpm: 850,
};

/** The vehicles in the order of the menu. */
export const VEHICLES: readonly VehicleSpec[] = [redHatchback, buggy, tank, bus, bicycle];

/** The vehicle with this id; the red car for an unknown one. */
export function vehicleSpec(id: string | null | undefined): VehicleSpec {
  return VEHICLES.find((spec) => spec.id === id) ?? redHatchback;
}

/** Size of the red car, for the modules that only need the footprint of a usual car. */
export const CAR_LENGTH = redHatchback.length;
export const CAR_WIDTH = redHatchback.width;
