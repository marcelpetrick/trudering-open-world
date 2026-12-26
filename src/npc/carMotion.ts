// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How the traffic cars look while they drive (REQ-077): turning and steered wheels, a body that dips
 * and leans on its springs, brake lamps and indicators. It only reads what the cars do (traffic.ts).
 */
import { CAR_DESIGNS, type CarDesign } from "../cars/carDesigns";
import type { CarPose } from "../cars/carFleet";
import type { Lane } from "./graph";
import type { TrafficCar } from "./traffic";
import { hazardLit } from "../cars/wreck";

/** Nose down (rad) for each m/s² of braking, and the lean for each m/s² to the side; the most. */
const DIP = 0.009;
const LEAN = 0.011;
const MOST_DIP = 0.04;
const MOST_LEAN = 0.06;
const MOST_STEER = 0.6;
/** The springs follow this fast (1/s). */
const SPRING = 6;
/** The brake lamps come on at this much braking (m/s²) and stay on down to the second value. */
const BRAKES = 0.7;
const RELEASED = 0.25;
/** A slower car (m/s) stands, with the foot on the brake. */
const STANDS = 0.3;
/** A car shows its turn from this far (m) before the end of its lane on. */
const SIGNAL_REACH = 35;
/** A bend of a turn link (rad) from which on it is a turn, and a drift (m/s) to another lane. */
const TURN = 0.5;
const DRIFT = 0.2;

const clamp = (value: number, most: number) => Math.min(most, Math.max(-most, value));
/** An angle from -PI to PI. */
const wrap = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

const bends = new WeakMap<Lane, number>();
/** How far (rad) a lane turns to the left from its start to its end. */
export function bendOf(lane: Lane): number {
  const known = bends.get(lane);
  if (known !== undefined) return known;
  const { xs, zs } = lane;
  const heading = (i: number) => {
    const at = (values: Float64Array, k: number) => values[k] as number;
    return Math.atan2(at(xs, i + 1) - at(xs, i), at(zs, i + 1) - at(zs, i));
  };
  const bend = wrap(heading(xs.length - 2) - heading(0));
  bends.set(lane, bend);
  return bend;
}

/** The side a car shows with its indicator: 1 left, -1 right, 0 none. */
export function signalOf(car: TrafficCar, lanes: readonly Lane[]): -1 | 0 | 1 {
  if (Math.abs(car.drift) > DRIFT) return car.drift > 0 ? 1 : -1;
  const lane = lanes[car.lane] as Lane;
  const far = !lane.junction && lane.length - car.s > SIGNAL_REACH;
  const link = lane.junction ? lane : lanes[car.route[0] ?? -1];
  if (far || !link?.junction) return 0;
  const bend = bendOf(link);
  if (Math.abs(bend) < TURN) return 0;
  return bend > 0 ? 1 : -1;
}

interface Motion extends CarPose {
  speed: number;
  heading: number;
  /** Acceleration (m/s²), smoothed. */
  gain: number;
  seen: boolean;
}

export function createCarMotion(lanes: readonly Lane[]) {
  const motions = new Map<number, Motion>();
  let time = 0;

  function drive(motion: Motion, car: TrafficCar, heading: number, seconds: number) {
    const { wheel, front, rear } = CAR_DESIGNS[car.variant] as CarDesign;
    const follow = 1 - Math.exp(-SPRING * seconds);
    const yaw = wrap(heading - motion.heading) / seconds;
    motion.gain += ((car.speed - motion.speed) / seconds - motion.gain) * follow;
    motion.speed = car.speed;
    motion.heading = heading;
    motion.turn = (motion.turn + (car.speed * seconds) / wheel) % (2 * Math.PI);
    const steer = Math.atan(((front - rear) * yaw) / Math.max(1, car.speed));
    motion.steer += (clamp(steer, MOST_STEER) - motion.steer) * follow;
    motion.pitch += (clamp(-DIP * motion.gain, MOST_DIP) - motion.pitch) * follow;
    motion.roll += (clamp(LEAN * car.speed * yaw, MOST_LEAN) - motion.roll) * follow;
    const least = motion.brake === 1 ? RELEASED : BRAKES;
    motion.brake = car.speed < STANDS || -motion.gain > least ? 1 : 0;
    motion.driver = car.flash ? 2 : 1;
    const side = signalOf(car, lanes);
    // Not all in step: each car started its blinker at another time.
    const lit = hazardLit(time + car.id * 0.23) ? 1 : 0;
    motion.left = side > 0 ? lit : 0;
    motion.right = side < 0 ? lit : 0;
  }

  return {
    /** One step for all cars; `headings` are theirs, in the same order. */
    step(
      seconds: number,
      cars: readonly TrafficCar[],
      headings: readonly { readonly heading: number }[],
    ) {
      if (seconds <= 0) return;
      time += seconds;
      cars.forEach((car, i) => {
        const { heading } = headings[i] as { readonly heading: number };
        const motion = motions.get(car.id) ?? {
          ...{ turn: 0, steer: 0, pitch: 0, roll: 0, brake: 0, left: 0, right: 0, driver: 1 },
          ...{ speed: car.speed, heading, gain: 0, seen: true },
        };
        motions.set(car.id, motion);
        motion.seen = true;
        drive(motion, car, heading, seconds);
      });
      for (const [id, motion] of motions) {
        if (!motion.seen) motions.delete(id);
        motion.seen = false;
      }
    },
    /** The pose of a car; undefined for one that has not driven yet. */
    of: (id: number): Readonly<CarPose> | undefined => motions.get(id),
    get size() {
      return motions.size;
    },
  };
}
