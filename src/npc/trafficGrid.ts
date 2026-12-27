// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-091: the people near the lanes that a car takes. A car measured the distance of everybody to
 * each of its lanes; now it asks only the cells of 16 m along them. The grid may give somebody who
 * is not in the way, but it never leaves out somebody who is, so the decisions stay the same.
 */
import type { Lane } from "./graph";

/** Somebody or something on the street, as a circle; a box makes it wide. */
interface Body {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly box?: unknown;
  readonly stopAtContact?: boolean;
}

/** Only circles up to this radius (m) are in the cells: the people. There are few wide things. */
export const SMALL = 0.5;
/** Room (m) for rounding. */
const SPARE = 0.01;
/** Hash buckets of the grid, a power of two well above the number of people. */
const BUCKETS = 1024;
/** At a corner of less than 45 degrees nobody counts who is farther beyond it than beside it. */
const GENTLE = Math.SQRT1_2;

const bucketOf = (cx: number, cz: number) =>
  (Math.imul(cx, 73_856_093) ^ Math.imul(cz, 19_349_663)) & (BUCKETS - 1);

/** One straight part of a lane: its start, its direction, and how far along it somebody counts. */
interface Part {
  readonly x: number;
  readonly z: number;
  readonly ux: number;
  readonly uz: number;
  from: number;
  to: number;
}

/**
 * The parts of a lane. Somebody beyond the end of a part counts as beside it when the end is the
 * nearest place of the lane: before a gentle corner only within `reach` m, else at any distance.
 */
function partsOf({ xs, zs, along }: Lane, reach: number): Part[] {
  const parts: Part[] = [];
  for (let k = 1; k < xs.length; k++) {
    const [x, z] = [xs[k - 1] as number, zs[k - 1] as number];
    const length = (along[k] as number) - (along[k - 1] as number);
    // A lane that is only a point has no direction.
    if (length === 0) continue;
    const [ux, uz] = [((xs[k] as number) - x) / length, ((zs[k] as number) - z) / length];
    const part = { x, z, ux, uz, from: -Infinity, to: Infinity };
    const last = parts.at(-1);
    if (last && last.ux * ux + last.uz * uz >= GENTLE) {
      last.to = (along[k - 1] as number) - (along[k - 2] as number) + reach;
      part.from = -reach;
    }
    parts.push(part);
  }
  return parts;
}

interface Cell {
  /** The middle of the cell. */
  readonly x: number;
  readonly z: number;
  readonly bucket: number;
}

/** All cells with a place where somebody counts who is up to `reach` m aside. */
function cellsAlong(lane: Lane, reach: number, cell: number): Cell[] {
  const parts = partsOf(lane, reach);
  const cells: Cell[] = [];
  const first = (values: Float64Array) => Math.floor((Math.min(...values) - reach) / cell);
  const last = (values: Float64Array) => Math.floor((Math.max(...values) + reach) / cell);
  for (let cx = first(lane.xs); cx <= last(lane.xs); cx++) {
    for (let cz = first(lane.zs); cz <= last(lane.zs); cz++) {
      const middle = { x: (cx + 0.5) * cell, z: (cz + 0.5) * cell };
      const meets = ({ x, z, ux, uz, from, to }: Part) => {
        const [dx, dz] = [middle.x - x, middle.z - z];
        // The cell reaches this far from its middle, along the part and across it.
        const half = (cell / 2) * (Math.abs(ux) + Math.abs(uz));
        const at = dx * ux + dz * uz;
        return Math.abs(dz * ux - dx * uz) <= reach + half && at >= from - half && at <= to + half;
      };
      if (parts.length > 0 && !parts.some(meets)) continue;
      cells.push({ ...middle, bucket: bucketOf(cx, cz) });
    }
  }
  return cells;
}

/** A grid for lanes on which a car takes `halfWidth` m to each side. */
export function createTrafficGrid(halfWidth: number, cell = 16) {
  const reach = halfWidth + SMALL + SPARE;
  const known = new WeakMap<Lane, readonly Cell[]>();
  const heads = new Int32Array(BUCKETS);
  let next = new Int32Array(0);
  const wide: number[] = [];
  const found: number[] = [];

  function cellsOf(lane: Lane) {
    let cells = known.get(lane);
    if (!cells) known.set(lane, (cells = cellsAlong(lane, reach, cell)));
    return cells;
  }

  return {
    /** The numbers of the bodies that are in no cell: every car asks for each of them. */
    wide: wide as readonly number[],
    /** Takes the bodies of this step. */
    fill(bodies: readonly Body[]) {
      wide.length = 0;
      heads.fill(-1);
      if (next.length < bodies.length) next = new Int32Array(2 * bodies.length);
      for (const [i, { x, z, radius, box, stopAtContact }] of bodies.entries()) {
        if (box || stopAtContact || radius > SMALL) {
          wide.push(i);
          continue;
        }
        const bucket = bucketOf(Math.floor(x / cell), Math.floor(z / cell));
        next[i] = heads[bucket] as number;
        heads[bucket] = i;
      }
    },
    /**
     * The numbers of all small bodies that may be in the way on the lane up to `range` m from the
     * place, in no order; somebody may be there twice. Read them before the next question.
     */
    near(lane: Lane, { x, z }: Pick<Body, "x" | "z">, range: number): readonly number[] {
      found.length = 0;
      const far = (range + cell * Math.SQRT1_2) ** 2;
      for (const middle of cellsOf(lane)) {
        if ((middle.x - x) ** 2 + (middle.z - z) ** 2 > far) continue;
        for (let i = heads[middle.bucket] as number; i >= 0; i = next[i] as number) found.push(i);
      }
      return found;
    },
  };
}
