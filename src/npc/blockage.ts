// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-028: what blocks a street, and which streets nobody gets through because of it. A driver who has
 * found out tells the others: they do not wait at a known thing before they look for a way round it, and
 * they take another street where none is. Pure state of one simulation.
 */
import type { Lane, RoadGraph } from "./graph";

interface XZ {
  readonly x: number;
  readonly z: number;
}

/** A thing that lies nearer than this (m) to a known one is the same thing. */
const SAME = 1.5;
/** After so long (s) somebody has to look again whether a street is still closed. */
export const CLOSED_SECONDS = 60;

interface Known extends XZ {
  /** The lanes that it closes, how far along each one, and for how many seconds more. */
  readonly closes: Map<number, { readonly s: number; left: number }>;
}

/** Per graph, the lanes that lead into each lane. */
const lanesBefore = new WeakMap<RoadGraph, readonly (readonly number[])[]>();

function before(graph: RoadGraph): readonly (readonly number[])[] {
  let known = lanesBefore.get(graph);
  if (!known) {
    const found: number[][] = graph.lanes.map(() => []);
    graph.lanes.forEach(({ next }, index) => {
      for (const on of next) (found[on] as number[]).push(index);
    });
    lanesBefore.set(graph, (known = found));
  }
  return known;
}

/** These lanes and all from which every way leads into them. */
function shutBy(graph: RoadGraph, closed: Iterable<number>): ReadonlySet<number> {
  const shut = new Set(closed);
  // A set also visits what is added on the way.
  for (const lane of shut)
    for (const from of before(graph)[lane] as readonly number[])
      if ((graph.lanes[from] as Lane).next.every((on) => shut.has(on))) shut.add(from);
  return shut;
}

export function createBlockages(graph: RoadGraph) {
  let things: Known[] = [];
  let shut: ReadonlySet<number> = new Set();
  const find = ({ x, z }: XZ) => things.find((one) => Math.hypot(one.x - x, one.z - z) < SAME);
  const update = () => {
    shut = shutBy(
      graph,
      things.flatMap(({ closes }) => [...closes.keys()]),
    );
  };
  return {
    /** The things that stand on the streets in this step: what is gone blocks nobody any more. */
    see(standing: () => readonly XZ[], seconds: number) {
      if (things.length === 0) return;
      const now = standing();
      let changed = false;
      things = things.filter((one) => {
        const stays = now.some(({ x, z }) => Math.hypot(one.x - x, one.z - z) < SAME);
        changed ||= !stays && one.closes.size > 0;
        return stays;
      });
      for (const { closes } of things)
        for (const [lane, state] of closes) {
          state.left -= seconds;
          if (state.left > 0) continue;
          closes.delete(lane);
          changed = true;
        }
      if (changed) update();
    },
    /** A driver has stood before this thing: the next ones look for a way round it at once. */
    know(thing: XZ) {
      if (!find(thing)) things.push({ x: thing.x, z: thing.z, closes: new Map() });
    },
    isKnown: (thing: XZ): boolean => find(thing) !== undefined,
    /** Nobody gets past this known thing, which lies `s` metres along the lane. */
    close(thing: XZ, lane: number, s: number) {
      const closes = find(thing)?.closes;
      if (!closes) return;
      const isNew = !closes.has(lane);
      closes.set(lane, { s, left: CLOSED_SECONDS });
      if (isNew) update();
    },
    /** True while a street is closed. */
    get any(): boolean {
      return shut.size > 0;
    },
    /** True when nobody gets through on this lane, or every way on from it leads into such a one. */
    isShut: (lane: number): boolean => shut.has(lane),
    /** How far (m) a car at this place still gets on its lane; Infinity where nothing closes it. */
    roadLeft(lane: number, s: number): number {
      if (!shut.has(lane)) return Infinity;
      // Who has come past a thing does not mind it.
      const ahead = things
        .flatMap(({ closes }) => closes.get(lane)?.s ?? [])
        .filter((at) => at > s);
      if (ahead.length > 0) return Math.min(...ahead) - s;
      const { next, length } = graph.lanes[lane] as Lane;
      return next.length > 0 && next.every((on) => shut.has(on)) ? length - s : Infinity;
    },
  };
}

export type Blockages = ReturnType<typeof createBlockages>;
