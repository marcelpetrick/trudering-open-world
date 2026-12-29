// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-082: how a tank presses a car down. The footprint of the car has a grid of heights. The tank
 * lowers each one to the room that is under it there: least under the tracks, a little more under
 * the belly, and more towards the bow and the stern. So the bonnet, the cabin or the boot goes flat,
 * by where the tank drives, and the rest of the car stays. The mesh (wrecks.ts), the height of the
 * wreck (pileup.ts) and the climbing tank (climbOver) all read this grid. No three.js.
 */
import { tank } from "../car/spec";
import { ALL_SHAPES, type CarShape } from "./carShapes";

/** The height (m) that a car keeps under a track and under the belly. */
export const TRACK_FLAT = 0.22;
const BELLY_FLAT = 0.42;
/** A car that is nowhere higher than this (m) is flat: it holds nothing and is no roof. */
export const FLAT_HEIGHT = 0.55;
/** The places of the grid over the width and the length of a car. */
export const ACROSS = 7;
export const ALONG = 17;

/** Half the width (m) that a track presses: its links and what bends beside them. */
const TRACK_HALF = 0.42;
/** The whole weight lies on the middle of the track, so far (m) each way. */
const HEAVY = 1.4;
/** The room (m) under the first and last road wheel, and under the bow and the stern. */
const WHEEL_ROOM = { track: 0.56, belly: 0.68 };
const BOW_ROOM = { track: 1.05, belly: 1.15 };
/** The grid changes in steps of this height (m), so that the mesh is not made again in each step. */
const STEP = 0.03;
/** Pressed sheet pulls its neighbour down: it rises at most this much (m) in a metre. */
const PULL = 1.4;
/** The nose of a car is this much lower than its belt line. */
const NOSE = 0.88;

interface Place {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface Press {
  readonly shape: CarShape;
  /** The height (m) at each place of the grid: ACROSS values from right to left, row by row. */
  readonly low: Float32Array;
  /** The same for the whole car. */
  readonly whole: Float32Array;
  /** Counts the changes: the mesh follows them. */
  version: number;
}

/** The bow and a side of the tank from its middle (m). */
const [BOW, BESIDE] = [tank.length / 2, tank.width / 2];

const between = (from: number, to: number, share: number) =>
  from + (to - from) * Math.min(1, Math.max(0, share));

/** The height (m) of a whole car over the ground, `z` metres ahead of its middle. */
export function restHeight(shape: CarShape, z: number): number {
  const { height, belt, cabinFront, cabinRear, roofFront, roofRear, length } = shape;
  if (z > roofFront) {
    const glass = between(height, belt, (z - roofFront) / (cabinFront - roofFront));
    return z <= cabinFront
      ? glass
      : between(belt, belt * NOSE, (z - cabinFront) / (length / 2 - cabinFront));
  }
  return z >= roofRear ? height : between(height, belt, (roofRear - z) / (roofRear - cabinRear));
}

/** A car that no tank has pressed yet. */
export function newPress(variant: number): Press {
  const shape = ALL_SHAPES[variant] as CarShape;
  const whole = Float32Array.from({ length: ACROSS * ALONG }, (_, i) =>
    restHeight(shape, (Math.floor(i / ACROSS) / (ALONG - 1) - 0.5) * shape.length),
  );
  // The roof is as high as the physics says, also where no row of the grid meets it.
  const top = whole.reduce((most, height) => Math.max(most, height), 0);
  for (let i = 0; i < whole.length; i++) if (whole[i] === top) whole[i] = shape.height;
  return { shape, whole, low: whole.slice(), version: 0 };
}

/** One of the two grids at a place in the frame of the car: x to the left, z ahead (m). */
export function gridAt({ shape }: Press, grid: Float32Array, x: number, z: number): number {
  const across = between(0, 1, x / shape.width + 0.5) * (ACROSS - 1);
  const along = between(0, 1, z / shape.length + 0.5) * (ALONG - 1);
  const column = Math.min(ACROSS - 2, Math.floor(across));
  const row = Math.min(ALONG - 2, Math.floor(along));
  const at = row * ACROSS + column;
  const side = (from: number) =>
    between(grid[from] as number, grid[from + 1] as number, across - column);
  return between(side(at), side(at + ACROSS), along - row);
}

/** The height (m) of the car as it is now at a place of its own frame. */
export const heightAt = (press: Press, x: number, z: number): number =>
  gridAt(press, press.low, x, z);

/** The height (m) of its highest place. */
export const pressHeight = ({ low }: Press): number =>
  low.reduce((most, height) => Math.max(most, height), 0);

/** How flat the car is: 0 while it is whole, 1 when the tracks have been everywhere. */
export function pressed({ low, whole }: Press): number {
  let sum = 0;
  low.forEach((height, i) => {
    const rest = whole[i] as number;
    sum += Math.min(1, (rest - height) / (rest - BELLY_FLAT));
  });
  return sum / low.length;
}

/** Where `heightsLeft` looks, as shares of the length: at both ends and at two places between them. */
const STATIONS = [-1 / 2, -1 / 6, 1 / 6, 1 / 2] as const;
export type HeightsLeft = readonly [number, number, number, number];

/** REQ-103: which share of its height the car has left at four places, from the rear to the front. */
export function heightsLeft(press: Press): HeightsLeft {
  const { shape, low, whole } = press;
  const across = (grid: Float32Array, along: number) => {
    let sum = 0;
    for (let i = 0; i < ACROSS; i++)
      sum += gridAt(press, grid, (i / (ACROSS - 1) - 0.5) * shape.width, along * shape.length);
    return sum;
  };
  return STATIONS.map(
    (along) => across(low, along) / across(whole, along),
  ) as unknown as HeightsLeft;
}

/** The room (m) between the road and a tank, in the frame of the tank: `side` to its left. */
export function underTank(side: number, ahead: number): number {
  const [aside, along] = [Math.abs(side), Math.abs(ahead)];
  if (aside > BESIDE || along > BOW) return Infinity;
  const track = Math.abs(aside - tank.track / 2) <= TRACK_HALF;
  const part = track ? "track" : "belly";
  const wheel = tank.wheelBase / 2;
  if (along > wheel)
    return between(WHEEL_ROOM[part], BOW_ROOM[part], (along - wheel) / (BOW - wheel));
  const flat = track ? TRACK_FLAT : BELLY_FLAT;
  return between(flat, WHEEL_ROOM[part], (along - HEAVY) / (wheel - HEAVY));
}

/** Pulls the places beside the pressed ones down, from both ends of the grid. */
function pull({ shape, low }: Press): void {
  const side = (PULL * shape.width) / (ACROSS - 1);
  const ahead = (PULL * shape.length) / (ALONG - 1);
  const lower = (i: number, other: number, rise: number) => {
    low[i] = Math.min(low[i] as number, (low[other] as number) + rise);
  };
  for (let i = 0; i < low.length; i++) {
    if (i % ACROSS > 0) lower(i, i - 1, side);
    if (i >= ACROSS) lower(i, i - ACROSS, ahead);
  }
  for (let i = low.length - 1; i >= 0; i--) {
    if (i % ACROSS < ACROSS - 1) lower(i, i + 1, side);
    if (i < low.length - ACROSS) lower(i, i + ACROSS, ahead);
  }
}

/** Presses the car down where the tank is over it now. True when it has changed. */
export function pressUnder(press: Press, car: Place, hull: Place): boolean {
  const { shape, low } = press;
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  const [hullSin, hullCos] = [Math.sin(hull.heading), Math.cos(hull.heading)];
  let changed = false;
  for (let i = 0; i < low.length; i++) {
    const x = ((i % ACROSS) / (ACROSS - 1) - 0.5) * shape.width;
    const z = (Math.floor(i / ACROSS) / (ALONG - 1) - 0.5) * shape.length;
    const dx = car.x + x * cos + z * sin - hull.x;
    const dz = car.z - x * sin + z * cos - hull.z;
    const room = underTank(dx * hullCos - dz * hullSin, dx * hullSin + dz * hullCos);
    if (room > (low[i] as number) - STEP) continue;
    low[i] = room;
    changed = true;
  }
  if (changed) {
    pull(press);
    press.version += 1;
  }
  return changed;
}

/** Where a track and the belly lie on a car: metres aside, and the room under them. */
const TRACK_LINES = [-0.25, 0, 0.25];
const BELLY_LINES = [-0.9, -0.45, 0, 0.45, 0.9];

/** A car under the tank, where it lies. */
export interface PressedCar extends Place {
  readonly press: Press;
}

/**
 * How far (m) the tank is above the road at a place under it, because it is on top of cars: by the
 * height of the car under the track there, or under the belly, whatever lifts it more.
 */
export function climbOver(
  hull: Place,
  cars: readonly PressedCar[],
): (x: number, z: number) => number {
  const [sin, cos] = [Math.sin(hull.heading), Math.cos(hull.heading)];
  const near = cars.filter(({ x, z, press: { shape } }) => {
    const reach = BOW + BESIDE + shape.length;
    return Math.hypot(x - hull.x, z - hull.z) < reach;
  });
  const heightOver = (side: number, ahead: number) => {
    const [x, z] = [hull.x + ahead * sin + side * cos, hull.z + ahead * cos - side * sin];
    let height = 0;
    for (const car of near) {
      const { shape } = car.press;
      const [carSin, carCos] = [Math.sin(car.heading), Math.cos(car.heading)];
      const [dx, dz] = [x - car.x, z - car.z];
      const [left, front] = [dx * carCos - dz * carSin, dx * carSin + dz * carCos];
      if (Math.abs(left) > shape.width / 2 || Math.abs(front) > shape.length / 2) continue;
      // Not higher than the room there: what is not pressed yet is in front of the wheel.
      const own = Math.min(heightAt(car.press, left, front), underTank(side, ahead));
      height = Math.max(height, own);
    }
    return height;
  };
  return (x, z) => {
    if (near.length === 0) return 0;
    const [dx, dz] = [x - hull.x, z - hull.z];
    const [side, ahead] = [dx * cos - dz * sin, dx * sin + dz * cos];
    const track = side >= 0 ? tank.track / 2 : -tank.track / 2;
    const tracks = TRACK_LINES.map((line) => heightOver(track + line, ahead));
    const belly = BELLY_LINES.map((line) => heightOver(line, ahead) - BELLY_FLAT);
    return Math.max(0, ...tracks, ...belly);
  };
}
