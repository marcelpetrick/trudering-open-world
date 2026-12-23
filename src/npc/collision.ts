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
 * REQ-039: the player's speed after a push of `impulse` m/s (equal masses) along `normal`, the
 * unit vector from the hit car towards the player's car. The car keeps its speed along the
 * heading; a push across it only steers it nowhere (the car does not slide sideways).
 */
export function keepSpeed(
  car: Pick<MovingCar, "heading" | "speed">,
  normal: readonly [number, number],
  impulse: number,
): number {
  return (
    car.speed + impulse * (normal[0] * Math.sin(car.heading) + normal[1] * Math.cos(car.heading))
  );
}

/** The mass (kg) of every car of the traffic, and of the red car. */
const CAR_MASS = redHatchback.mass;

/**
 * The rules of a hit are for two cars of one mass (A-36). A vehicle of `mass` kg that hits a car
 * at `impact` m/s pushes it like an equal car at this closing speed.
 */
export function closingFor(impact: number, mass: number): number {
  return (impact * 2 * mass) / (mass + CAR_MASS);
}

/** The speed (m/s) that the vehicle itself loses by the impulse on the car that it hit. */
export function lossFor(impulse: number, mass: number): number {
  return (impulse * CAR_MASS) / mass;
}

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

/**
 * Resolves the player's car against NPC cars. A hard hit bounces back a little, a soft one
 * stops the car, as with walls. `impact` is the closing speed along the contact normal.
 */
export function resolveCarAgainstBoxes<T extends MovingCar>(
  car: T,
  boxes: readonly (Box & Velocity)[],
  halfLength: number,
  halfWidth: number,
): { car: T; impact: number; hit: number; normal: [number, number] } {
  let result = car;
  let impact = 0;
  let hit = -1;
  let normal: [number, number] = [0, 0];
  boxes.forEach((other, index) => {
    const contact = boxContact({ ...result, halfLength, halfWidth }, other);
    if (!contact) return;
    const { nx, nz, depth } = contact;
    const fx = Math.sin(result.heading);
    const fz = Math.cos(result.heading);
    const into = result.speed * (fx * nx + fz * nz);
    const otherX = other.vx ?? other.speed * Math.sin(other.heading);
    const otherZ = other.vz ?? other.speed * Math.cos(other.heading);
    const closing = (result.speed * fx - otherX) * nx + (result.speed * fz - otherZ) * nz;
    if (-closing > impact || hit < 0) {
      impact = Math.max(impact, -closing);
      hit = index;
      normal = [nx, nz];
    }
    const speed = into < -3 ? -0.08 * result.speed : into < 0 ? 0 : result.speed;
    result = {
      ...result,
      x: result.x + nx * (depth + SLOP),
      z: result.z + nz * (depth + SLOP),
      speed,
    };
  });
  return { car: result, impact, hit, normal };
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
