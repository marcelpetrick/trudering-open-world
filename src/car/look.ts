// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-061, REQ-093: looking around from a vehicle. The chase camera (camera.ts) goes on behind the
 * vehicle as if nobody looked; here its finished view is turned round the vehicle. So without a look
 * the picture is exactly that of the chase camera, also in a drift, a jump and in reverse. Pure.
 */
import { WALK_SPEED } from "../game/walker";
import { freeWay } from "../plane/camera";
import type { Solids } from "../plane/solids";
import type { ChaseCameraState } from "./camera";

export interface ChaseLook {
  /** What the player has dragged: a turn round the vehicle, 0 is behind it, and up (rad). */
  readonly yaw: number;
  readonly pitch: number;
  /** The finger or the mouse button is still down. */
  readonly held: boolean;
  /** Seconds since the drag. */
  readonly rested: number;
  /** The turn for the look back, or to a side without leaves, as far as it has got (rad). */
  readonly swing: number;
  /** Share of the way to its place that the eye has: less than 1 before a wall. */
  readonly reach: number;
}

export const AHEAD: ChaseLook = {
  ...{ yaw: 0, pitch: 0, held: false, rested: Infinity, swing: 0, reach: 1 },
};

/** How far a drag looks down from below and from above the usual view (rad). */
const LOWEST = -0.3;
const HIGHEST = 0.6;
/** The view swings back so long after the drag (s), and only faster than somebody walks. */
const REST = 2;
/** How fast it swings home, looks back, and moves in before a wall and out again behind it (1/s). */
const HOME_RATE = 1.6;
const BACK_RATE = 9;
const IN_RATE = 10;
const OUT_RATE = 2.5;
/** The eye looks at the vehicle between these heights over the ground, as an angle (rad). */
const FLATTEST = 0.05;
const STEEPEST = 1.35;
/** So near over the vehicle at most: right above it the view has no direction. */
const NEAREST = 0.15;
/** Leaves nearer to the eye than this fill the picture (m). */
export const LEAVES = 1;
/** The sides that are tried for a free view: the nearest to the place behind the vehicle first. */
const SIDES = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2, -2, 2.4, -2.4, 2.8, -2.8, Math.PI];

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
type Place = Pick<Point, "x" | "z">;
type Rear = Pick<ChaseCameraState, "position" | "lookAt">;
type Touch = Pick<Solids, "touch">;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** Closes a part of the gap; the last thousandth at once, so that it ends. */
const closer = (from: number, to: number, part: number) =>
  Math.abs(to - from) < 1e-3 ? to : from + (to - from) * part;
const share = (rate: number, seconds: number) => -Math.expm1(-rate * seconds);

/** A drag by yaw and pitch (rad), with the signs of the walk camera. */
export function turnLook(look: ChaseLook = AHEAD, yaw: number, pitch: number): ChaseLook {
  const turn = look.yaw + yaw;
  return {
    ...look,
    // Within half a turn, so the view swings back the short way.
    yaw: Math.atan2(Math.sin(turn), Math.cos(turn)),
    pitch: clamp(look.pitch + pitch, LOWEST, HIGHEST),
    ...{ held: true, rested: 0 },
  };
}

/** The end of the drag. */
export const restLook = (look: ChaseLook): ChaseLook => ({ ...look, held: false, rested: 0 });

export interface LookNow {
  readonly seconds: number;
  /** Of the vehicle (m/s), negative in reverse. */
  readonly speed: number;
  /** The player holds the key for the look back. */
  readonly back: boolean;
  /** The turn to a side with a free view (rad), see freeTurn. */
  readonly aside: number;
  /** Reduced motion: the view jumps and does not swing. */
  readonly calm: boolean;
}

/** The look one picture later. */
export function stepLook(look: ChaseLook, { seconds, speed, back, aside, calm }: LookNow) {
  const rested = look.held ? 0 : look.rested + seconds;
  const part = (rate: number) => (calm ? 1 : share(rate, seconds));
  const goes = rested > REST && Math.abs(speed) > WALK_SPEED;
  const home = (angle: number) => (goes ? closer(angle, 0, part(HOME_RATE)) : angle);
  const [yaw, pitch] = [home(look.yaw), home(look.pitch)];
  const behind = Math.PI - yaw;
  // Of all full turns to the front of the vehicle the one that is nearest to the view now.
  const near = behind + 2 * Math.PI * Math.round((look.swing - behind) / (2 * Math.PI));
  const swing = closer(look.swing, back ? near : aside, part(BACK_RATE));
  return { ...look, yaw, pitch, rested, swing };
}

/** A place turned round the vehicle, as its heading turns. */
function turned(point: Point, { x, z }: Place, turn: number): Point {
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const [dx, dz] = [point.x - x, point.z - z];
  return { x: x + dx * cos + dz * sin, y: point.y, z: z + dz * cos - dx * sin };
}

/** Lifts the eye by an angle on a circle round the vehicle, at the height that it looks at. */
function lifted(eye: Point, { x, z }: Place, middle: number, pitch: number): Point {
  const flat = Math.hypot(eye.x - x, eye.z - z);
  const up = eye.y - middle;
  const angle = Math.atan2(up, flat);
  const next = clamp(angle + pitch, Math.min(angle, FLATTEST), Math.max(angle, STEEPEST));
  const radius = Math.hypot(up, flat);
  const wide = (radius * Math.cos(next)) / flat;
  return {
    x: x + (eye.x - x) * wide,
    y: middle + radius * Math.sin(next),
    z: z + (eye.z - z) * wide,
  };
}

const apart = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
/** The share of the way between two places on which nothing touches the eye. */
function freeShare(from: Point, to: Point, solids: Touch) {
  const length = apart(from, to);
  const way = {
    x: (to.x - from.x) / length,
    y: (to.y - from.y) / length,
    z: (to.z - from.z) / length,
  };
  return freeWay(from, way, length, solids) / length;
}

/**
 * The view of a look: that of the chase camera, turned round the vehicle. The eye comes from a place
 * over the vehicle and stops before a wall, so it is never in the vehicle. Beside a row of houses the
 * way gets up to 12 m shorter from one picture to the next. So the eye moves in fast, but does not
 * jump; for some pictures it can be behind the wall, which nobody sees from there.
 */
export function lookView(
  { position, lookAt }: Rear,
  vehicle: Place,
  look: Pick<ChaseLook, "yaw" | "pitch" | "swing" | "reach">,
  seconds: number,
  walls: Touch,
): { readonly eye: Point; readonly target: Point; readonly reach: number } {
  const turn = look.yaw + look.swing;
  const looks = turn !== 0 || look.pitch !== 0;
  if (!looks && look.reach === 1) return { eye: position, target: lookAt, reach: 1 };
  const place = lifted(turned(position, vehicle, turn), vehicle, lookAt.y, look.pitch);
  const over = { x: vehicle.x, y: Math.max(place.y, position.y), z: vehicle.z };
  // The view behind the vehicle has no walls: it is that of the chase camera.
  const most = looks ? Math.max(NEAREST, freeShare(over, place, walls)) : 1;
  const rate = most < look.reach ? IN_RATE : OUT_RATE;
  const reach = closer(look.reach, most, share(rate, seconds));
  const at = (from: number, to: number) => from + (to - from) * reach;
  return {
    eye:
      reach === 1
        ? place
        : { x: at(over.x, place.x), y: at(over.y, place.y), z: at(over.z, place.z) },
    target: turned(lookAt, vehicle, turn),
    reach,
  };
}

/**
 * REQ-095: the smallest turn of the view from which nothing stands before the vehicle and no leaves
 * hang before the eye; 0 when there is none.
 */
export function freeTurn({ position, lookAt }: Rear, vehicle: Place, solids: Touch): number {
  const middle = { x: vehicle.x, y: lookAt.y, z: vehicle.z };
  return (
    SIDES.find((turn) => {
      const eye = turned(position, vehicle, turn);
      return (
        solids.touch(eye.x, eye.y, eye.z, LEAVES) === 0 && freeShare(middle, eye, solids) === 1
      );
    }) ?? 0
  );
}
