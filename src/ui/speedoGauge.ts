// SPDX-License-Identifier: GPL-3.0-or-later
// What the speedometer shows (REQ-064, A-63): the scale of each vehicle and of the airplane, the
// marks on it, the reading of this moment and the damping of the needle. Pure.
import { gearLabel, type CarState } from "../car/physics";
import { bus } from "../car/busSpec";
import { buggy, redHatchback, tank, type VehicleId, type VehicleSpec } from "../car/spec";
import { isMenuSpec } from "../car/takenSpecs";
import type { PlayerState } from "../game/playerPlace";

export interface DialScale {
  /** The end of the scale and the distance of its long marks, in km/h. */
  readonly max: number;
  readonly step: number;
  /** A mark in red: the speed limit in town. */
  readonly limit?: number;
  /** The scale of the engine speed and the start of its red zone, in rpm. */
  readonly engine?: { readonly max: number; readonly red: number };
  /** The speed is the one through the air, so the dial counts no way on the ground. */
  readonly air?: true;
}

/** The speed limit in a German town, in km/h. */
const TOWN = 50;

/** The red zone starts where the gearbox shifts up at full throttle. */
const scaleOf = (spec: VehicleSpec, max: number, step: number): DialScale => ({
  max,
  step,
  limit: TOWN,
  engine: { max: Math.ceil(spec.redlineRpm / 1000) * 1000, red: spec.upshiftFullRpm },
});

/** Each scale ends above the top speed of its vehicle: 200, 110, 60, 80 and, with the boost, 35 km/h. */
const SCALES: Readonly<Record<VehicleId, DialScale>> = {
  hatchback: scaleOf(redHatchback, 220, 20),
  buggy: scaleOf(buggy, 160, 20),
  tank: scaleOf(tank, 80, 10),
  bus: scaleOf(bus, 100, 20),
  // It never gets near the limit, and it has no engine.
  bicycle: { max: 40, step: 5 },
};

export const vehicleScale = (id: VehicleId): DialScale => SCALES[id];

/** The long marks of a car of the street, and the room above its top speed (km/h). */
const TAKEN_STEP = 20;
const TAKEN_ROOM = 5;
/** One scale for each type: the dial is drawn anew for another object. */
const taken = new Map<VehicleSpec, DialScale>();
function takenScale(spec: VehicleSpec): DialScale {
  const top = Math.ceil((Math.round(spec.maxSpeed * 3.6) + TAKEN_ROOM) / TAKEN_STEP) * TAKEN_STEP;
  const scale = taken.get(spec) ?? scaleOf(spec, top, TAKEN_STEP);
  taken.set(spec, scale);
  return scale;
}

/** The airplane reaches 210 km/h: 200 ahead and 18 m/s up. */
export const PLANE_SCALE: DialScale = { max: 220, step: 20, air: true };

/** The scale covers this part of the circle, in degrees; the gap is at the bottom. */
export const SWEEP = 270;

/** Clockwise turn from the top, in degrees, of the place of a value on the scale. */
export function dialAngle(value: number, max: number): number {
  return SWEEP * (Math.min(Math.max(value / max, 0), 1) - 0.5);
}

export interface DialMark {
  readonly value: number;
  readonly long: boolean;
  readonly red: boolean;
  /** True where the number stands beside the mark. */
  readonly label: boolean;
}

/**
 * The marks in order. Numbers stand at every `every`-th long mark and at the limit. A number less
 * than `room` degrees away from the limit gives way to it.
 */
export function dialMarks({ max, step, limit }: DialScale, every: number, room: number) {
  const marks: DialMark[] = [];
  for (let half = 0; half <= (2 * max) / step; half++) {
    const value = (half * step) / 2;
    const red = value === limit;
    const crowded = limit !== undefined && (Math.abs(value - limit) * SWEEP) / max < room;
    marks.push({
      value,
      long: red || half % 2 === 0,
      red,
      label: red || (half % (2 * every) === 0 && !crowded),
    });
  }
  return marks;
}

export interface Gauge {
  readonly scale: DialScale;
  /** In km/h, never below 0. */
  readonly speed: number;
  /** Both are missing in the airplane and on the bicycle. */
  readonly gear?: string;
  readonly rpm?: number;
}

/** Slower than this (km/h) counts as standing. */
const REST = 0.5;
/** Faster backwards than this (m/s) shows R in every gear. */
const BACKWARDS = 0.5;

/** The reading for the driver or the pilot; undefined for a player on foot. */
export function readGauge(
  state: PlayerState,
  car: Pick<CarState, "speed" | "drive">,
  spec: VehicleSpec,
  plane: { readonly vx: number; readonly vy: number; readonly vz: number } | undefined,
): Gauge | undefined {
  if (plane) return { scale: PLANE_SCALE, speed: Math.hypot(plane.vx, plane.vy, plane.vz) * 3.6 };
  if (state !== "car") return undefined;
  const scale = isMenuSpec(spec) ? SCALES[spec.id] : takenScale(spec);
  const kmh = Math.abs(car.speed) * 3.6;
  const speed = kmh < REST ? 0 : kmh;
  if (!scale.engine) return { scale, speed };
  return {
    ...{ scale, speed },
    gear: car.speed < -BACKWARDS ? "R" : gearLabel(car),
    rpm: car.drive?.rpm ?? spec.idleRpm,
  };
}

/** Moves a shown value towards the real one; `near` ends the way. */
export function ease(shown: number, real: number, seconds: number, near: number): number {
  const next = real + (shown - real) * Math.exp(-RATE * seconds);
  return Math.abs(next - real) < near ? real : next;
}

/** How fast the needles follow, per second. */
const RATE = 12;
/** The needle is on the speed when it is this near, in km/h. */
const NEAR = 0.05;
/** The hardest brakes take 35 km/h per second. A bigger loss than this is a crash. */
const CRASH = 8;
const CRASH_PER_SECOND = 45;

/** The speed that the needle shows after `seconds`: damped, but in a crash it falls at once. */
export function approach(shown: number, speed: number, seconds: number): number {
  if (shown - speed > CRASH + CRASH_PER_SECOND * seconds) return speed;
  return ease(shown, speed, seconds, NEAR);
}
