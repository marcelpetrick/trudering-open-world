// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-067: wooden ramps on the open ground of a flat town. A rule places them from the world data at
 * the start, so they need no file and follow the map when it changes. No three.js.
 */
import type { CollisionRing, Passing } from "../car/collision";
import type { WalkGraph } from "../npc/graph";
import type { RoadSurface } from "../roads/height";

/** A ramp from the middle of its low end; it rises towards its heading (0 is +z, as a car). */
export interface Ramp {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly length: number;
  readonly height: number;
  /** Earth over a hole before the ramp and under it, where there is one. */
  readonly apron?: Apron;
}

/** World heights of the straight line up to which the earth fills, at its low and its high end. */
export type Apron = readonly [from: number, to: number];

type HeightAt = (x: number, z: number) => number;

/** Wide enough for the tank (3.7 m). */
export const RAMP_WIDTH = 4.6;
/**
 * Small, middle and big. Their middle is 30 to 34 % steep, the edge 58 %. On a shorter ramp the
 * nose of the bus would go deeper into the deck.
 */
export const RAMP_SIZES = [
  { length: 7, height: 1.55 },
  { length: 8, height: 1.7 },
  { length: 9, height: 1.85 },
] as const;
export const RAMP_COUNT = 10;
/** Least distance (m) between two ramps. */
export const RAMP_SPACING = 130;

/**
 * The slope of the deck so far (m) before its edge, as a multiple of the slope at the end of the
 * entry. It begins with 0 at the low end and changes evenly between these places. A car takes off
 * with the slope from 0.6 to 2.2 m before the edge (flight.ts), depending on where its last step
 * ends. That part is nearly straight, so the same speed gives nearly the same jump. It still bends
 * up a little: from a straight part a dip of the meadow would lift the car before the edge.
 */
const DECK = [
  { before: 2.4, slope: 1 },
  { before: 0.7, slope: 1.22 },
  { before: 0, slope: 2.03 },
] as const;
/** The solid part begins where the deck is as high (m) as a kerb. */
const KERB = 0.13;
/**
 * The middle of a vehicle comes onto it from so far (m) before its low end, and rolls so far over its
 * edge: enough for one that is 12 m long.
 */
const APPROACH = 6;
const LEAVE = 7;
/**
 * The earth begins so far (m) before the low end and ends under the edge. It thins out over `fade`
 * beside the ramp and where it begins. A ramp gets it only when a hole under the line is deeper
 * than `least`.
 */
export const APRON = { length: 12, fade: 1.5, least: 0.1, step: 0.5 } as const;
/** A car in the air is over it from this share of its height on. */
const OVER = 0.8;

/** Metres along the ramp from its low end, and across it. */
function onRamp({ x, z, heading }: Ramp, px: number, pz: number): [along: number, across: number] {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return [(px - x) * sin + (pz - z) * cos, (px - x) * cos - (pz - z) * sin];
}

/** Height of a deck of this length whose entry ends with a slope of 1. */
function unitHeight(length: number, along: number): number {
  let [from, slope, height] = [0, 0, 0];
  for (const next of DECK) {
    const to = length - next.before;
    const run = Math.min(along, to) - from;
    const end = slope + ((next.slope - slope) * run) / (to - from);
    height += (run * (slope + end)) / 2;
    if (along <= to) break;
    [from, slope] = [to, next.slope];
  }
  return height;
}

/** Height of the deck above the ground at a distance from the low end. */
export function deckHeight({ length, height }: Ramp, along: number): number {
  return (height * unitHeight(length, along)) / unitHeight(length, length);
}

/** No point of a ramp is so far (m) from its low end, and none of its earth. */
const REACH = 10;
const APRON_REACH = 14;

/** Whether a point is within this square around the low end: the quick test for every wheel. */
const isNear = ({ x, z }: Ramp, px: number, pz: number, reach: number) =>
  Math.abs(px - x) <= reach && Math.abs(pz - z) <= reach;

/**
 * Height of what carries the wheels at a place along and across a ramp, over this bare ground: the
 * earth before it and under it, and the deck.
 */
export function rampGround(ramp: Ramp, along: number, across: number, ground: number): number {
  const { length, apron } = ramp;
  if (along > length) return ground;
  const side = Math.abs(across) - RAMP_WIDTH / 2;
  let height = ground;
  if (apron && along >= -APRON.length && side < APRON.fade) {
    const [from, to] = apron;
    const run = along + APRON.length;
    const line = from + ((to - from) * run) / (APRON.length + length);
    const share = Math.min(1, 1 - side / APRON.fade, run / APRON.fade);
    height += Math.max(0, line - ground) * share;
  }
  return along >= 0 && side <= 0 ? height + deckHeight(ramp, along) : height;
}

/** The earth that a ramp needs, so that a vehicle does not jump out of a hole before it. */
export function apronOf(ramp: Ramp, groundAt: HeightAt): Apron | undefined {
  const { x, z, heading, length } = ramp;
  const at = (along: number) =>
    groundAt(x + along * Math.sin(heading), z + along * Math.cos(heading));
  const apron: Apron = [at(-APRON.length), at(length)];
  for (let along = -APRON.length; along <= length; along += APRON.step) {
    const ground = at(along);
    if (rampGround({ ...ramp, height: 0, apron }, along, 0, ground) - ground > APRON.least)
      return apron;
  }
  return undefined;
}

/** The ramp under a point. */
export function rampAt(ramps: readonly Ramp[], x: number, z: number): Ramp | undefined {
  return ramps.find((ramp) => {
    if (!isNear(ramp, x, z, REACH)) return false;
    const [along, across] = onRamp(ramp, x, z);
    return along >= 0 && along <= ramp.length && Math.abs(across) <= RAMP_WIDTH / 2;
  });
}

/** The ramp whose upper edge a vehicle passes in the step from its deck to a place behind it. */
export function leftRamp(
  ramps: readonly Ramp[],
  from: Readonly<{ x: number; z: number }>,
  to: Readonly<{ x: number; z: number }>,
): Ramp | undefined {
  const ramp = rampAt(ramps, from.x, from.z);
  if (!ramp) return undefined;
  const [along, across] = onRamp(ramp, to.x, to.z);
  return along > ramp.length && Math.abs(across) <= RAMP_WIDTH / 2 ? ramp : undefined;
}

/** The ground with the ramps on it; a ramp that joins the list later counts from then on. */
export function withRamps(groundAt: HeightAt, ramps: readonly Ramp[]): HeightAt {
  return (x, z) => {
    const ground = groundAt(x, z);
    const ramp = ramps.find((one) => isNear(one, x, z, one.apron ? APRON_REACH : REACH));
    return ramp ? rampGround(ramp, ...onRamp(ramp, x, z), ground) : ground;
  };
}

/** The solid part of a ramp for the car grid: its back and its sides stop a car. */
export function rampObstacle(ramp: Ramp): { ring: CollisionRing; passing: Passing } {
  const { x, z, heading, length, height } = ramp;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const half = RAMP_WIDTH / 2;
  const entry = length - DECK[0].before;
  const low = Math.sqrt((2 * entry * KERB * unitHeight(length, length)) / height);
  const ring = [
    [low, -half],
    [length, -half],
    [length, half],
    [low, half],
  ].map(
    ([along = 0, across = 0]) =>
      [x + along * sin + across * cos, z + along * cos - across * sin] as const,
  );
  const open: Passing["open"] = (px, pz, dx, dz) => {
    const [along, across] = onRamp(ramp, px, pz);
    // Beside the ramp only a car that rolls off it moves away from its middle.
    const beside = Math.abs(across) > half && (dx * cos - dz * sin) * across <= 0;
    if (beside || along < -APPROACH) return false;
    return along <= length || (along <= length + LEAVE && dx * sin + dz * cos >= 0);
  };
  return { ring, passing: { top: height * OVER, open } };
}

/** For nearPath of the rule: looks at the paths of the walk graph. */
export function nearWalk({ xs, zs, edges }: Pick<WalkGraph, "xs" | "zs" | "edges">) {
  return (x: number, z: number, reach: number): boolean =>
    edges.some(({ a, b }) => {
      const [ax, az] = [xs[a] as number, zs[a] as number];
      const [dx, dz] = [(xs[b] as number) - ax, (zs[b] as number) - az];
      const share = ((x - ax) * dx + (z - az) * dz) / Math.max(dx * dx + dz * dz, 1e-9);
      const t = Math.min(1, Math.max(0, share));
      return Math.hypot(ax + t * dx - x, az + t * dz - z) < reach;
    });
}

/** What the rule needs to know of the world. */
export interface RampSites {
  /** The place of the car at the start: the search begins there. */
  readonly start: { readonly x: number; readonly z: number };
  readonly bounds: {
    readonly xMin: number;
    readonly xMax: number;
    readonly zMin: number;
    readonly zMax: number;
  };
  readonly contains: (x: number, z: number) => boolean;
  readonly surfaceAt: (x: number, z: number) => RoadSurface;
  readonly groundAt: HeightAt;
  /** True when a box with this middle, heading, length and width touches nothing solid. */
  readonly isFree: (
    x: number,
    z: number,
    heading: number,
    length: number,
    width: number,
  ) => boolean;
  /** True when somebody may walk within `reach` metres of this place. */
  readonly nearPath: (x: number, z: number, reach: number) => boolean;
}

/** The search looks at a point in every square of this size (m), and at so many headings there. */
const SEARCH = 32;
const HEADINGS = 12;
/** No ramp so near (m) to the start. */
const START_ROOM = 60;
/**
 * Free way before the low end and behind the edge (m), and half its width. The red car lands inside
 * it also at its top speed of 200 km/h.
 */
const RUN_UP = 40;
export const LANDING = 225;
const HALF_WAY = 4.5;
/** Another ramp keeps so far (m) from the middle line of this way. */
const APART = 14;
/** A car that crosses the edge up to so far (rad) off the way of the ramp meets nothing solid either. */
const CROOKED = Math.PI / 18;
/** Room (m) for a car that flies there. */
const CAR_ROOM = 2.5;
/** The way is tested in pieces of this length (m). */
const PIECE = 10;
/** Room (m) around the ramp without a house, a tree or a fence, so none stands before a door. */
const CLEAR = 24;
/** People walk no nearer (m) to a ramp. */
const PATH_ROOM = 9;
/** The way rises or falls at most by this share. */
const FLAT = 0.03;
/** No bump under a ramp is higher (m) than this above the ground 1 m before and behind it. */
const EVEN = 0.01;

/** Points of a coarse square grid (m): true on open ground of the world. Each one is looked up once. */
const COARSE = 8;
function openGround({ bounds, contains, surfaceAt }: RampSites) {
  const { xMin, xMax, zMin } = bounds;
  const columns = Math.ceil((xMax - xMin) / COARSE) + 1;
  const known = new Map<number, boolean>();
  return (px: number, pz: number): boolean => {
    const [column, row] = [Math.round((px - xMin) / COARSE), Math.round((pz - zMin) / COARSE)];
    const key = row * columns + column;
    let open = known.get(key);
    if (open === undefined) {
      const [x, z] = [xMin + column * COARSE, zMin + row * COARSE];
      known.set(key, (open = contains(x, z) && surfaceAt(x, z) === "other"));
    }
    return open;
  };
}

/** True when a car can run up, jump and roll out in this direction. */
function hasWay(ramp: Ramp, sites: RampSites, isOpen: ReturnType<typeof openGround>): boolean {
  const { x, z, heading, length } = ramp;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const { contains, surfaceAt, groundAt, isFree } = sites;
  const free = (from: number, to: number, width: number) => {
    const middle = (from + to) / 2;
    return isFree(x + middle * sin, z + middle * cos, heading, to - from, width);
  };
  // The quick tests come first; the exact look at the ground comes after what rules out most places.
  for (let along = -RUN_UP; along <= length + LANDING; along += PIECE)
    if (!isOpen(x + along * sin, z + along * cos)) return false;
  /** Open ground on the way and at both its sides, looked at in steps of so many metres. */
  const isGround = (step: number) => {
    for (let along = -RUN_UP; along <= length + LANDING; along += step) {
      const [px, pz] = [x + along * sin, z + along * cos];
      if (!contains(px, pz)) return false;
      for (const across of [-HALF_WAY, 0, HALF_WAY])
        if (surfaceAt(px + across * cos, pz - across * sin) !== "other") return false;
    }
    return true;
  };
  let last = groundAt(x - RUN_UP * sin, z - RUN_UP * cos);
  for (let along = PIECE - RUN_UP; along <= length + LANDING; along += PIECE) {
    const height = groundAt(x + along * sin, z + along * cos);
    if (Math.abs(height - last) > FLAT * PIECE) return false;
    last = height;
  }
  // The deck lies on the ground, so a bump there would lift a car before the edge.
  const under = (along: number) => groundAt(x + along * sin, z + along * cos);
  for (let along = 0; along <= length; along += 0.5)
    if (under(along) - (under(along - 1) + under(along + 1)) / 2 > EVEN) return false;
  if (!isGround(PIECE)) return false;
  if (!free((length - CLEAR) / 2, (length + CLEAR) / 2, CLEAR)) return false;
  for (let along = -RUN_UP; along < length + LANDING; along += CLEAR)
    if (!free(along, Math.min(along + CLEAR, length + LANDING), 2 * HALF_WAY)) return false;
  const [edgeX, edgeZ] = [x + length * sin, z + length * cos];
  for (const way of [heading - CROOKED, heading + CROOKED])
    for (let far = CLEAR / 2; far < LANDING; far += CLEAR)
      if (!isFree(edgeX + far * Math.sin(way), edgeZ + far * Math.cos(way), way, CLEAR, CAR_ROOM))
        return false;
  // A lane of 3 m fits between two pieces, so the few places that are left get an exact look.
  return isGround(1);
}

/** True when the other ramp stands in the way to this one or in its landing, also of a crooked jump. */
function inWay(ramp: Ramp, other: Ramp): boolean {
  const [along, across] = onRamp(ramp, other.x, other.z);
  const behind = along - ramp.length;
  if (along < -RUN_UP - other.length || behind > LANDING + other.length) return false;
  return Math.abs(across) < APART + Math.max(0, behind) * Math.tan(CROOKED);
}

/** The ramps of a world: from the start outwards, wherever there is room for a jump. */
export function placeRamps(sites: RampSites): Ramp[] {
  const { start, bounds, surfaceAt, groundAt, nearPath } = sites;
  const points: { x: number; z: number; far: number }[] = [];
  for (let x = bounds.xMin + SEARCH / 2; x < bounds.xMax; x += SEARCH) {
    for (let z = bounds.zMin + SEARCH / 2; z < bounds.zMax; z += SEARCH) {
      const far = Math.hypot(x - start.x, z - start.z);
      if (far >= START_ROOM) points.push({ x, z, far });
    }
  }
  points.sort((a, b) => a.far - b.far);
  const isOpen = openGround(sites);
  const ramps: Ramp[] = [];
  for (const { x, z } of points) {
    if (ramps.length === RAMP_COUNT) break;
    if (ramps.some((ramp) => Math.hypot(ramp.x - x, ramp.z - z) < RAMP_SPACING)) continue;
    if (surfaceAt(x, z) !== "other") continue;
    const size = RAMP_SIZES[ramps.length % RAMP_SIZES.length] as (typeof RAMP_SIZES)[number];
    for (let turn = 0; turn < HEADINGS; turn++) {
      const ramp = { x, z, heading: (turn * 2 * Math.PI) / HEADINGS, ...size };
      if (ramps.some((other) => inWay(ramp, other) || inWay(other, ramp))) continue;
      if (!hasWay(ramp, sites, isOpen)) continue;
      if (!nearPath(x, z, PATH_ROOM)) {
        const apron = apronOf(ramp, groundAt);
        ramps.push(apron ? { ...ramp, apron } : ramp);
      }
      break;
    }
  }
  return ramps;
}
