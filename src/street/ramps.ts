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
}

type HeightAt = (x: number, z: number) => number;

/** Wide enough for the tank (3.7 m). */
export const RAMP_WIDTH = 4.6;
/** Small, middle and big; the edge is 24 to 26 % steep. */
export const RAMP_SIZES = [
  { length: 5, height: 0.6 },
  { length: 6, height: 0.75 },
  { length: 7, height: 0.9 },
] as const;
export const RAMP_COUNT = 10;
/** Least distance (m) between two ramps. */
export const RAMP_SPACING = 220;

/** The solid part begins at this share of the length: before it a ramp is as low as a kerb. */
const SOLID_FROM = 0.42;
/** A car drives onto it from so far (m) before its low end, and rolls so far over its edge. */
const APPROACH = 3;
const LEAVE = 4.5;
/** A car in the air is over it from this share of its height on. */
const OVER = 0.8;

/** Metres along the ramp from its low end, and across it. */
function onRamp({ x, z, heading }: Ramp, px: number, pz: number): [along: number, across: number] {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return [(px - x) * sin + (pz - z) * cos, (px - x) * cos - (pz - z) * sin];
}

/** Height of the deck above the ground at a distance from the low end: a curve, flat at first. */
export function deckHeight({ length, height }: Ramp, along: number): number {
  return height * (along / length) ** 2;
}

/** No point of a ramp is so far (m) from its low end. */
const REACH = 8;

/** The ramp under a point. */
export function rampAt(ramps: readonly Ramp[], x: number, z: number): Ramp | undefined {
  return ramps.find((ramp) => {
    if (Math.abs(x - ramp.x) > REACH || Math.abs(z - ramp.z) > REACH) return false;
    const [along, across] = onRamp(ramp, x, z);
    return along >= 0 && along <= ramp.length && Math.abs(across) <= RAMP_WIDTH / 2;
  });
}

/** The ground with the ramps on it; a ramp that joins the list later counts from then on. */
export function withRamps(groundAt: HeightAt, ramps: readonly Ramp[]): HeightAt {
  return (x, z) => {
    const ramp = rampAt(ramps, x, z);
    return groundAt(x, z) + (ramp ? deckHeight(ramp, onRamp(ramp, x, z)[0]) : 0);
  };
}

/** The solid part of a ramp for the car grid: its back and its sides stop a car. */
export function rampObstacle(ramp: Ramp): { ring: CollisionRing; passing: Passing } {
  const { x, z, heading, length, height } = ramp;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const half = RAMP_WIDTH / 2;
  const ring = [
    [length * SOLID_FROM, -half],
    [length, -half],
    [length, half],
    [length * SOLID_FROM, half],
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

/** The search looks at a point in every square of this size (m), and at eight headings there. */
const SEARCH = 24;
const HEADINGS = 8;
/** No ramp so near (m) to the start. */
const START_ROOM = 60;
/** Free way before the low end and behind the edge (m), and half its width. */
const RUN_UP = 40;
const LANDING = 90;
const HALF_WAY = 4.5;
/** The way is tested in pieces of this length (m). */
const PIECE = 10;
/** Room (m) around the ramp without a house, a tree or a fence, so none stands before a door. */
const CLEAR = 24;
/** People walk no nearer (m) to a ramp. */
const PATH_ROOM = 9;
/** The way rises or falls at most by this share. */
const FLAT = 0.03;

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
  let last: number | undefined;
  // The quick tests come first; the boxes in the car grid are slow.
  for (let along = -RUN_UP; along <= length + LANDING; along += PIECE)
    if (!isOpen(x + along * sin, z + along * cos)) return false;
  for (let along = -RUN_UP; along <= length + LANDING; along += PIECE) {
    const [px, pz] = [x + along * sin, z + along * cos];
    if (!contains(px, pz)) return false;
    for (const across of [-HALF_WAY, 0, HALF_WAY])
      if (surfaceAt(px + across * cos, pz - across * sin) !== "other") return false;
    const height = groundAt(px, pz);
    if (last !== undefined && Math.abs(height - last) > FLAT * PIECE) return false;
    last = height;
  }
  const free = (from: number, to: number, width: number) => {
    const middle = (from + to) / 2;
    return isFree(x + middle * sin, z + middle * cos, heading, to - from, width);
  };
  if (!free((length - CLEAR) / 2, (length + CLEAR) / 2, CLEAR)) return false;
  for (let along = -RUN_UP; along < length + LANDING; along += CLEAR)
    if (!free(along, Math.min(along + CLEAR, length + LANDING), 2 * HALF_WAY)) return false;
  return true;
}

/** The ramps of a world: from the start outwards, wherever there is room for a jump. */
export function placeRamps(sites: RampSites): Ramp[] {
  const { start, bounds, surfaceAt, nearPath } = sites;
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
      if (!hasWay(ramp, sites, isOpen)) continue;
      if (!nearPath(x, z, PATH_ROOM)) ramps.push(ramp);
      break;
    }
  }
  return ramps;
}
