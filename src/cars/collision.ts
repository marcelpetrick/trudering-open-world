// SPDX-License-Identifier: GPL-3.0-or-later
/** Oriented boxes for NPC cars: contacts with the player's car and pushes for people. */
import { redHatchback } from "../car/spec";

export interface Box {
  readonly x: number;
  readonly z: number;
  /** 0 faces +z, as the player's car. */
  readonly heading: number;
  readonly halfLength: number;
  readonly halfWidth: number;
}

/** A car as a box. A vehicle in the air passes over it above its height (m, REQ-067). */
export interface CarBox extends Box {
  readonly height: number;
}

/** How high (m) a vehicle is above the ground while it flies (REQ-067). */
export interface Flying {
  readonly flight?: { readonly above: number } | undefined;
}

/** True while a vehicle is in the air above the roof of the car. */
export const isOver = ({ flight }: Flying, { height }: Pick<CarBox, "height">): boolean =>
  (flight?.above ?? 0) > height;

/** Move the first box by (nx, nz) * depth to free it from the second. */
export interface Contact {
  nx: number;
  nz: number;
  depth: number;
}

export interface MovingCar {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly speed: number;
  /** In a drift the nose is turned by the slip angle (rad) off the way of the car (REQ-066). */
  readonly tyres?: { readonly slipAngle: number } | undefined;
}

/** The angle (rad) of the way of a car at a positive speed: its nose without the slip. */
export function wayAngle({ heading, tyres }: Pick<MovingCar, "heading" | "tyres">): number {
  return heading - (tyres?.slipAngle ?? 0);
}

/** The unit [x, z] along which a car drives at a positive speed: its way, not its nose. */
export function wayOf(car: Pick<MovingCar, "heading" | "tyres">): [number, number] {
  const way = wayAngle(car);
  return [Math.sin(way), Math.cos(way)];
}

/** The unit [x, z] in which a car moves now: along its way, or against it in reverse. */
export function travelOf(car: Pick<MovingCar, "heading" | "speed" | "tyres">): [number, number] {
  const [x, z] = wayOf(car);
  return car.speed < 0 ? [-x, -z] : [x, z];
}

/**
 * How a box moves: forwards along its heading at `speed` m/s, or, for a thrown car that
 * slides and turns (REQ-039), with its own velocity (vx, vz) in m/s.
 */
export interface Velocity {
  readonly speed: number;
  readonly vx?: number | undefined;
  readonly vz?: number | undefined;
}

/**
 * REQ-059: the player's speed after a push of `impulse` m/s by a parked car along `normal`, the
 * unit vector from the hit car towards the player's car. Only the part of the push along the way
 * of the car counts, in a drift too; a push across its way changes nothing.
 */
export function keepSpeed(
  car: Pick<MovingCar, "heading" | "speed" | "tyres">,
  normal: readonly [number, number],
  impulse: number,
): number {
  const [x, z] = wayOf(car);
  return car.speed + impulse * (normal[0] * x + normal[1] * z);
}

/** The mass (kg) of the red car, which counts for every parked car. */
const CAR_MASS = redHatchback.mass;

/**
 * The push of a parked car is a rule for two cars of one mass (pushBody in flight.ts, A-57). A
 * vehicle of `mass` kg that hits it at `impact` m/s pushes it like an equal car at this closing
 * speed. A hit from above dents every car by this speed (REQ-067).
 */
export function closingFor(impact: number, mass: number): number {
  return (impact * 2 * mass) / (mass + CAR_MASS);
}

/** The speed (m/s) that the vehicle itself loses by the impulse on the car that it hit. */
export function lossFor(impulse: number, mass: number): number {
  return (impulse * CAR_MASS) / mass;
}

/** REQ-041: the share of its speed that a car keeps when it hits a post, driven or thrown. */
export const POST_KEEP = 0.6;

/** A tiny extra push so that a freed box does not touch again by rounding. */
const SLOP = 1e-6;

function axes(box: Box): [number, number][] {
  const s = Math.sin(box.heading);
  const c = Math.cos(box.heading);
  return [
    [s, c],
    [c, -s],
  ];
}

function reach(box: Box, [ux, uz]: [number, number]) {
  const [[fx, fz], [rx, rz]] = axes(box) as [[number, number], [number, number]];
  return box.halfLength * Math.abs(fx * ux + fz * uz) + box.halfWidth * Math.abs(rx * ux + rz * uz);
}

/** The free way (m) between two boxes along the best axis; below 0 when they overlap. */
export function boxGap(a: Box, b: Box): number {
  const gaps = [...axes(a), ...axes(b)].map((axis) => {
    const distance = (b.x - a.x) * axis[0] + (b.z - a.z) * axis[1];
    return Math.abs(distance) - reach(a, axis) - reach(b, axis);
  });
  return Math.max(...gaps);
}

/** Separating-axis test of two boxes; undefined when they do not overlap. */
export function boxContact(a: Box, b: Box): Contact | undefined {
  let best: Contact | undefined;
  for (const axis of [...axes(a), ...axes(b)]) {
    const [ux, uz] = axis;
    const distance = (b.x - a.x) * ux + (b.z - a.z) * uz;
    const depth = reach(a, axis) + reach(b, axis) - Math.abs(distance);
    if (depth <= 0) return undefined;
    if (!best || depth < best.depth) {
      const sign = distance > 0 ? -1 : 1;
      best = { nx: sign * ux, nz: sign * uz, depth };
    }
  }
  return best;
}

function corners(box: Box): [number, number][] {
  const [[fx, fz], [rx, rz]] = axes(box) as [[number, number], [number, number]];
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([a = 0, s = 0]) => {
    const [along, side] = [a * box.halfLength, s * box.halfWidth];
    return [box.x + along * fx + side * rx, box.z + along * fz + side * rz];
  });
}

/**
 * REQ-068: where the box `a` touches the box `b`, on the outline of `b`: the middle of what they
 * share, moved out along the contact normal. So a hit at a corner counts there.
 */
export function touchPoint(a: Box, b: Box, { nx, nz }: Contact): [number, number] {
  let shared = corners(a);
  const sides = axes(b).flatMap(([ux, uz], k) => {
    const half = k === 0 ? b.halfLength : b.halfWidth;
    return [
      { ux, uz, half },
      { ux: -ux, uz: -uz, half },
    ];
  });
  for (const { ux, uz, half } of sides) {
    const over = ([x, z]: [number, number]) => (x - b.x) * ux + (z - b.z) * uz - half;
    shared = shared.flatMap((point, i) => {
      const next = shared[(i + 1) % shared.length] as [number, number];
      const [here, there] = [over(point), over(next)];
      const kept: [number, number][] = here <= 0 ? [point] : [];
      if (here < 0 !== there < 0 && here !== there) {
        const t = here / (here - there);
        kept.push([point[0] + t * (next[0] - point[0]), point[1] + t * (next[1] - point[1])]);
      }
      return kept;
    });
  }
  if (shared.length === 0) {
    const { x, z } = nearestOnBox(b, a.x, a.z);
    return [x, z];
  }
  const x = shared.reduce((sum, point) => sum + point[0], 0) / shared.length;
  const z = shared.reduce((sum, point) => sum + point[1], 0) / shared.length;
  const out = Math.min(
    ...sides.map(({ ux, uz, half }) => {
      const rate = nx * ux + nz * uz;
      return rate > 1e-9 ? (half - (x - b.x) * ux - (z - b.z) * uz) / rate : Infinity;
    }),
  );
  return [x + out * nx, z + out * nz];
}

/**
 * Resolves the player's car against NPC cars. A hard hit bounces back a little, a soft one
 * stops the car, as with walls. A drifting car moves along its way (wayOf). `impact` is the closing
 * speed along the contact normal and `point` the place of the hardest contact.
 */
export function resolveCarAgainstBoxes<T extends MovingCar>(
  car: T,
  boxes: readonly (Box & Velocity)[],
  halfLength: number,
  halfWidth: number,
): {
  car: T;
  impact: number;
  hit: number;
  normal: [number, number];
  point?: [number, number] | undefined;
} {
  let result = car;
  let impact = 0;
  let hit = -1;
  let normal: [number, number] = [0, 0];
  let point: [number, number] | undefined;
  boxes.forEach((other, index) => {
    const own = { ...result, halfLength, halfWidth };
    const contact = boxContact(own, other);
    if (!contact) return;
    const { nx, nz, depth } = contact;
    const [fx, fz] = wayOf(result);
    const into = result.speed * (fx * nx + fz * nz);
    const otherX = other.vx ?? other.speed * Math.sin(other.heading);
    const otherZ = other.vz ?? other.speed * Math.cos(other.heading);
    const closing = (result.speed * fx - otherX) * nx + (result.speed * fz - otherZ) * nz;
    if (-closing > impact || hit < 0) {
      impact = Math.max(impact, -closing);
      hit = index;
      normal = [nx, nz];
      point = touchPoint(own, other, contact);
    }
    const speed = into < -3 ? -0.08 * result.speed : into < 0 ? 0 : result.speed;
    result = {
      ...result,
      x: result.x + nx * (depth + SLOP),
      z: result.z + nz * (depth + SLOP),
      speed,
    };
  });
  return { car: result, impact, hit, normal, point };
}

/** The point of the box outline nearest to (x, z); from inside, the nearest side. */
export function nearestOnBox(box: Box, x: number, z: number): { x: number; z: number } {
  const [[fx, fz], [rx, rz]] = axes(box) as [[number, number], [number, number]];
  const dx = x - box.x;
  const dz = z - box.z;
  let along = Math.min(Math.max(dx * fx + dz * fz, -box.halfLength), box.halfLength);
  let side = Math.min(Math.max(dx * rx + dz * rz, -box.halfWidth), box.halfWidth);
  if (box.halfLength - Math.abs(along) < box.halfWidth - Math.abs(side)) {
    along = (along < 0 ? -1 : 1) * box.halfLength;
  } else {
    side = (side < 0 ? -1 : 1) * box.halfWidth;
  }
  return { x: box.x + along * fx + side * rx, z: box.z + along * fz + side * rz };
}

/** Pushes a circle out of a box; undefined when it is already clear. */
export function circleOutOfBox(
  x: number,
  z: number,
  radius: number,
  box: Box,
): { x: number; z: number } | undefined {
  const [[fx, fz], [rx, rz]] = axes(box) as [[number, number], [number, number]];
  const dx = x - box.x;
  const dz = z - box.z;
  const along = dx * fx + dz * fz;
  const side = dx * rx + dz * rz;
  const nearAlong = Math.min(Math.max(along, -box.halfLength), box.halfLength);
  const nearSide = Math.min(Math.max(side, -box.halfWidth), box.halfWidth);
  const gapAlong = along - nearAlong;
  const gapSide = side - nearSide;
  const distance = Math.hypot(gapAlong, gapSide);
  if (distance >= radius) return undefined;
  let outAlong: number;
  let outSide: number;
  if (distance > 0) {
    outAlong = nearAlong + (gapAlong / distance) * radius;
    outSide = nearSide + (gapSide / distance) * radius;
  } else if (box.halfLength - Math.abs(along) < box.halfWidth - Math.abs(side)) {
    outAlong = (along < 0 ? -1 : 1) * (box.halfLength + radius);
    outSide = side;
  } else {
    outAlong = along;
    outSide = (side < 0 ? -1 : 1) * (box.halfWidth + radius);
  }
  return {
    x: box.x + outAlong * fx + outSide * rx,
    z: box.z + outAlong * fz + outSide * rz,
  };
}

/**
 * The places just past each side of a box (front, back, left, right) where a circle that
 * overlaps it would be clear, nearest first; empty when the circle is already clear.
 */
export function circleExits(
  x: number,
  z: number,
  radius: number,
  box: Box,
): { x: number; z: number }[] {
  if (!circleOutOfBox(x, z, radius, box)) return [];
  const [[fx, fz], [rx, rz]] = axes(box) as [[number, number], [number, number]];
  const dx = x - box.x;
  const dz = z - box.z;
  const along = dx * fx + dz * fz;
  const side = dx * rx + dz * rz;
  const length = box.halfLength + radius;
  const width = box.halfWidth + radius;
  return [
    [length, side],
    [-length, side],
    [along, width],
    [along, -width],
  ]
    .map(([a = 0, s = 0]) => ({
      x: box.x + a * fx + s * rx,
      z: box.z + a * fz + s * rz,
      move: Math.hypot(a - along, s - side),
    }))
    .sort((p, q) => p.move - q.move)
    .map(({ x: px, z: pz }) => ({ x: px, z: pz }));
}
