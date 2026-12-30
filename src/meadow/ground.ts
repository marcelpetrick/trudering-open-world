// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: what the meadow knows of the world: where a lawn is, what covers it, and how far the next
 * house is. People mow around their houses and around goals; only open land farther away has long grass.
 */
import type { WorldBounds } from "../game/worldArea";
import type { RoadSurface } from "../roads/height";
import { APRON, RAMP_WIDTH, type Ramp } from "../street/ramps";
import type { MeadowGround } from "./plants";

interface Spot {
  readonly x: number;
  readonly z: number;
}
type CoverAt = (x: number, z: number) => RoadSurface | undefined;

export interface MeadowPlaces {
  /** The map of lawnBits.ts and what it covers. */
  readonly lawns: Uint8Array;
  readonly bounds: WorldBounds;
  /** The streets, the paths and the verges, as drawn. */
  readonly coverAt: CoverAt;
  /** The sports ground and the school yards: all that is drawn there is a court. */
  readonly courtAt: CoverAt;
  readonly inHouse: (x: number, z: number) => boolean;
  readonly ramps: readonly Ramp[];
  readonly houses: readonly (readonly Spot[])[];
  readonly goals: readonly (readonly [x: number, z: number, ...rest: number[]])[];
  readonly heightAt: (x: number, z: number) => number;
}

/** The share of lawn in the nine square metres around a place, from 0 to 1. */
export function lawnShare(lawns: Uint8Array, { xMin, zMin, xMax, zMax }: WorldBounds) {
  const [width, height] = [xMax - xMin, zMax - zMin];
  return (x: number, z: number) => {
    const [column, row] = [Math.floor(x - xMin), Math.floor(z - zMin)];
    if (column < 1 || row < 1 || column >= width - 1 || row >= height - 1) return 0;
    let count = 0;
    for (let y = row - 1; y <= row + 1; y++)
      for (let cell = y * width + column - 1; cell <= y * width + column + 1; cell++)
        count += ((lawns[cell >> 3] as number) >> (cell & 7)) & 1;
    // A third of them is the far side of an edge or the noise of the photo.
    return Math.min(1, Math.max(0, (count - 3) / 4));
  };
}

/** Grass is mown up to so far from a house or a goal, and is wild from the second distance on (m). */
const MOWN_TO = 15;
const WILD_FROM = 35;
/** The distance to the next house is known at the corners of squares of this edge (m). */
const STEP = 16;

/** From 0 beside a house to 1 far from all; smooth between the corners of a square. */
export function openLand(
  houses: MeadowPlaces["houses"],
  goals: MeadowPlaces["goals"],
): (x: number, z: number) => number {
  const boxes = new Float64Array(4 * (houses.length + goals.length));
  houses.forEach((ring, house) => {
    const [xs, zs] = [ring.map(({ x }) => x), ring.map(({ z }) => z)];
    boxes.set([Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], 4 * house);
  });
  goals.forEach(([x, z], goal) => {
    boxes.set([x, z, x, z], 4 * (houses.length + goal));
  });
  function measure(x: number, z: number): number {
    let nearest = Infinity;
    for (let at = 0; at < boxes.length; at += 4) {
      const dx = Math.max((boxes[at] as number) - x, 0, x - (boxes[at + 2] as number));
      const dz = Math.max((boxes[at + 1] as number) - z, 0, z - (boxes[at + 3] as number));
      nearest = Math.min(nearest, dx * dx + dz * dz);
    }
    return Math.min(1, Math.max(0, (Math.sqrt(nearest) - MOWN_TO) / (WILD_FROM - MOWN_TO)));
  }
  const known = new Map<number, number>();
  function corner(i: number, j: number): number {
    const key = (i + 32768) * 65536 + (j + 32768);
    let open = known.get(key);
    if (open === undefined) known.set(key, (open = measure(i * STEP, j * STEP)));
    return open;
  }
  return (x, z) => {
    const [i, j] = [Math.floor(x / STEP), Math.floor(z / STEP)];
    const [u, v] = [x / STEP - i, z / STEP - j];
    const north = corner(i, j) * (1 - u) + corner(i + 1, j) * u;
    return north * (1 - v) + (corner(i, j + 1) * (1 - u) + corner(i + 1, j + 1) * u) * v;
  };
}

/**
 * Whether the ramp stands at a place, or the brown earth before and beside it. Each tuft of a new square
 * asks for all ramps, so its direction is worked out once (REQ-073).
 */
function rampTest({ x, z, heading, length, apron }: Ramp): (px: number, pz: number) => boolean {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const [before, beside] = apron ? [APRON.length, APRON.fade] : [0, 0];
  return (px, pz) => {
    const along = (px - x) * sin + (pz - z) * cos;
    const side = Math.abs((px - x) * cos - (pz - z) * sin) - RAMP_WIDTH / 2;
    return along >= -before && along <= length && side <= beside;
  };
}

export function meadowGround(places: MeadowPlaces): MeadowGround {
  const { coverAt, courtAt, inHouse, heightAt } = places;
  const ramps = places.ramps.map(rampTest);
  return {
    lawnAt: lawnShare(places.lawns, places.bounds),
    coverAt(x, z) {
      const cover = coverAt(x, z);
      if (cover !== undefined && cover !== "other") return "bare";
      if (courtAt(x, z) || inHouse(x, z) || ramps.some((isRamp) => isRamp(x, z))) return "bare";
      return cover && "verge";
    },
    heightAt,
    openAt: openLand(places.houses, places.goals),
  };
}
