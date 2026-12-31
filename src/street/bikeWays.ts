// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: how far somebody on foot is from the nearest bicycle, and where the next one helps most. The
 * walks are a net of points. Who walks may cross a street anywhere, but not a house. Pure.
 */
import type { Steps } from "../guard/steps";
import type { WalkGraph } from "../npc/graph";
import { createCells, type Spot } from "./cells";

export interface WalkPoint extends Spot {
  /** The direction of the walk (radians, 0 is +z), and the length of its piece round the point (m). */
  readonly way: number;
  readonly piece: number;
  readonly crossing: boolean;
  /** A front door is near. */
  readonly home: boolean;
  /** From here to the nearest bicycle (m); Infinity when it is farther than `KNOWN`. */
  metres: number;
  /** No bicycle fits near it. */
  barren: boolean;
  /** Nothing more can be done for who stands here. */
  givenUp: boolean;
  /** The points from which one step leads here. */
  next?: readonly WalkPoint[];
}

/** From one point of a walk to the next (m). */
const EVERY = 8;
/** From one side of a street to the other, and from point to point of a walk (m). */
const ACROSS = 14;
/** The ways to the bicycles are known up to this length (m). */
const KNOWN = 130;
/** So many edges are laid in one step. */
const SLICE = 60;

export type Walks = ReturnType<typeof netOf>;

/** The points of all walks. `isHome` says whether a place belongs to a house. */
export function* layWalks(
  { xs, zs, edges }: Pick<WalkGraph, "xs" | "zs" | "edges">,
  isHome: (spot: Spot) => boolean,
): Steps<Walks> {
  const points: WalkPoint[] = [];
  const cells = createCells<WalkPoint>(ACROSS);
  for (const [index, { a, b, length, crossing }] of edges.entries()) {
    const [ax, az] = [xs[a] as number, zs[a] as number];
    const [dx, dz] = [(xs[b] as number) - ax, (zs[b] as number) - az];
    const count = Math.max(1, Math.round(length / EVERY));
    for (let i = 0; i < count; i++) {
      const share = (i + 0.5) / count;
      const spot = { x: ax + dx * share, z: az + dz * share };
      const point: WalkPoint = {
        ...{ ...spot, way: Math.atan2(dx, dz), piece: length / count, crossing },
        ...{ home: !crossing && isHome(spot), metres: Infinity, barren: false, givenUp: false },
      };
      points.push(point);
      cells.add(point, point);
    }
    if (index % SLICE === SLICE - 1) yield;
  }
  return netOf(points, (spot, reach) => cells.near(spot, reach));
}

function netOf(
  points: readonly WalkPoint[],
  near: (spot: Spot, reach: number) => readonly WalkPoint[],
) {
  /**
   * Goes from a place over the net. `comes` gets each point with the length of the way to it, some
   * more than once, and says whether that is shorter than before.
   */
  function walk(from: Spot, most: number, comes: (point: WalkPoint, metres: number) => boolean) {
    const waiting: ((readonly [point: WalkPoint, metres: number])[] | undefined)[] = [];
    const go = (start: Spot, next: readonly WalkPoint[], metres: number) => {
      for (const point of next) {
        const way = metres + Math.sqrt((point.x - start.x) ** 2 + (point.z - start.z) ** 2);
        if (way <= most && comes(point, way)) (waiting[Math.floor(way)] ??= []).push([point, way]);
      }
    };
    go(from, near(from, ACROSS), 0);
    // The list grows while it is read: the nearest points come first, to a metre.
    for (const group of waiting)
      for (const [point, way] of group ?? []) go(point, (point.next ??= near(point, ACROSS)), way);
  }

  return {
    points,
    near,
    /** A bicycle stands here now. */
    serve(bike: Spot) {
      walk(bike, KNOWN, (point, metres) => {
        if (metres >= point.metres) return false;
        point.metres = metres;
        return true;
      });
    },
    /**
     * The place for the next bicycle: at most `most` metres of way from this point, there where the
     * others are farthest away. Undefined when none fits near it.
     */
    ahead(from: WalkPoint, most: number): WalkPoint | undefined {
      const ways = new Map<WalkPoint, number>();
      walk(from, most, (point, metres) => {
        if (metres >= (ways.get(point) ?? Infinity)) return false;
        ways.set(point, metres);
        return true;
      });
      let best: WalkPoint | undefined;
      let least: readonly [far: number, metres: number] = [-1, -1];
      for (const [point, metres] of ways) {
        if (point.crossing || point.barren || point.home !== from.home) continue;
        const far = Math.min(point.metres, KNOWN);
        if (far < least[0] || (far === least[0] && metres <= least[1])) continue;
        best = point;
        least = [far, metres];
      }
      return best;
    },
  };
}

/** The points that are farther than `within` from every bicycle; the one next to the others first. */
export function openPoints({ points }: Pick<Walks, "points">, home: boolean, within: number) {
  const left = points.filter((point) => point.home === home && !point.crossing);
  return {
    next(): WalkPoint | undefined {
      let best: WalkPoint | undefined;
      // The list is looked through for each bicycle, so those that are done leave it on the way.
      let count = 0;
      for (const point of left) {
        if (point.metres <= within || point.givenUp) continue;
        left[count++] = point;
        if (!best || point.metres < best.metres) best = point;
      }
      left.length = count;
      return best;
    },
  };
}
