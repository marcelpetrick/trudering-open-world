// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Street distances and routes over the lane graph (REQ-050, docs/tech.md B40).
 *
 * The player may turn round anywhere and drive or walk against a one-way street, so every lane can
 * be used in both directions. Going against a lane costs more in the search, so a route keeps to
 * the right-hand lane and takes the proper carriageway where there is one. The length of a route
 * is always its true length.
 */
import { lanePose, nearestOnLane, type Lane } from "../npc/graph";
import type { Spot } from "./places";

/** A metre against the driving direction counts as this many metres in the search. */
const AGAINST = 1.5;
/** Lanes up to this much farther than the nearest one may also be the start or the end (m). */
const SIDE = 12;
/** Route points closer than this are one point (m). */
const SAME = 0.05;

export interface StreetRoute {
  /** Length in metres, with the ways to and from the street. */
  readonly metres: number;
  /**
   * The time in seconds at the speed limits of its lanes. The ways to and from the street take the
   * limit of the lane beside them.
   */
  readonly seconds: number;
  /** From the start to the target, both included. */
  readonly points: readonly Spot[];
}

export interface StreetField {
  /** The way from a place to the target of the field; undefined without a street between them. */
  from(x: number, z: number): StreetRoute | undefined;
}

export interface Streets {
  /** Searches the whole network once; the routes of the field are then cheap. */
  toward(target: Spot): StreetField;
}

/** A search of the whole network that goes on in parts, because all of it stops the game (REQ-073). */
export interface StreetSearch {
  /** Follows up to this many corners; returns the field once the search is through. */
  run(corners: number): StreetField | undefined;
}

export interface StreetSearches extends Streets {
  search(target: Spot): StreetSearch;
}

/** The spot on a lane at distance s along it, that lies aside metres from a place. */
interface Join {
  readonly lane: number;
  readonly s: number;
  readonly aside: number;
}

/** The best way on from one end of a lane: over which lane, in which direction. */
interface Step {
  readonly cost: number;
  /** The lane to follow; the target lies on it when to is set. */
  readonly lane: number;
  readonly forward: boolean;
  readonly to?: Join;
}

/** Joins lane ends into street corners: returns the corner of the start and the end per lane. */
function corners(lanes: readonly Lane[]): (lane: number, end: boolean) => number {
  const parent = lanes.flatMap((_, index) => [2 * index, 2 * index + 1]);
  const root = (corner: number): number => {
    let top = corner;
    while (parent[top] !== top) top = parent[top] as number;
    parent[corner] = top;
    return top;
  };
  lanes.forEach((lane, index) => {
    for (const next of lane.next) parent[root(2 * index + 1)] = root(2 * next);
  });
  return (lane, end) => root(2 * lane + (end ? 1 : 0));
}

/** A binary heap of [cost, corner] pairs, the lowest cost first. */
class Queue {
  private readonly items: [cost: number, corner: number][] = [];

  push(cost: number, corner: number) {
    const { items } = this;
    let at = items.length;
    while (at > 0) {
      const up = (at - 1) >> 1;
      const above = items[up] as [number, number];
      if (above[0] <= cost) break;
      items[at] = above;
      at = up;
    }
    items[at] = [cost, corner];
  }

  pop(): [cost: number, corner: number] | undefined {
    const { items } = this;
    const top = items[0];
    const last = items.pop();
    if (last && items.length > 0) {
      let at = 0;
      for (;;) {
        let down = 2 * at + 1;
        if ((items[down + 1]?.[0] ?? Infinity) < (items[down]?.[0] ?? Infinity)) down++;
        const below = items[down];
        if (!below || below[0] >= last[0]) break;
        items[at] = below;
        at = down;
      }
      items[at] = last;
    }
    return top;
  }
}

/** A point of a route with the speed limit (m/s) on the way to it. */
interface Mark extends Spot {
  readonly limit: number;
}

/** The points of a lane between two distances along it, in the direction of travel. */
function stretch(lane: Lane, from: number, to: number): Mark[] {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const inner = Array.from(lane.along, (along, index) => ({
    along,
    x: lane.xs[index] as number,
    z: lane.zs[index] as number,
  })).filter(({ along }) => along > low && along < high);
  const points = [lanePose(lane, low), ...inner, lanePose(lane, high)].map(({ x, z }) => ({
    x,
    z,
    limit: lane.speed,
  }));
  return from <= to ? points : points.reverse();
}

/** Drops points on the spot of the one before and measures the rest. */
function measured(points: readonly Mark[]): StreetRoute {
  let metres = 0;
  let seconds = 0;
  const kept: Spot[] = [];
  for (const { x, z, limit } of points) {
    const last = kept.at(-1) ?? { x, z };
    const step = Math.hypot(x - last.x, z - last.z);
    if (kept.length > 0 && step < SAME) continue;
    metres += step;
    seconds += step / limit;
    kept.push({ x, z });
  }
  return { metres, seconds, points: kept };
}

export function createStreets(lanes: readonly Lane[]): StreetSearches {
  const cornerOf = corners(lanes);
  /** The lanes that start or end at each corner. */
  const around = new Map<number, { lane: number; end: boolean }[]>();
  const boxes = lanes.map((lane, index) => {
    for (const end of [false, true]) {
      const corner = cornerOf(index, end);
      const there = around.get(corner) ?? [];
      there.push({ lane: index, end });
      around.set(corner, there);
    }
    return {
      minX: Math.min(...lane.xs),
      maxX: Math.max(...lane.xs),
      minZ: Math.min(...lane.zs),
      maxZ: Math.max(...lane.zs),
    };
  });

  /** The nearest lane and every other one within SIDE of its distance. */
  function joins(x: number, z: number): Join[] {
    let nearest = Infinity;
    const found: Join[] = [];
    lanes.forEach((lane, index) => {
      const box = boxes[index] as (typeof boxes)[number];
      const dx = Math.max(box.minX - x, x - box.maxX, 0);
      const dz = Math.max(box.minZ - z, z - box.maxZ, 0);
      if (Math.hypot(dx, dz) > nearest + SIDE) return;
      const { s } = nearestOnLane(lane, x, z);
      const pose = lanePose(lane, s);
      const aside = Math.hypot(pose.x - x, pose.z - z);
      nearest = Math.min(nearest, aside);
      found.push({ lane: index, s, aside });
    });
    return found.filter(({ aside }) => aside <= nearest + SIDE);
  }

  function search(target: Spot): StreetSearch {
    const ends = joins(target.x, target.z);
    const steps = new Map<number, Step>();
    const queue = new Queue();
    const reach = (corner: number, step: Step) => {
      if (step.cost >= (steps.get(corner)?.cost ?? Infinity)) return;
      steps.set(corner, step);
      queue.push(step.cost, corner);
    };
    for (const to of ends) {
      const { lane, s, aside } = to;
      const rest = (lanes[lane] as Lane).length - s;
      reach(cornerOf(lane, false), { cost: aside + s, lane, forward: true, to });
      reach(cornerOf(lane, true), { cost: aside + AGAINST * rest, lane, forward: false, to });
    }

    function run(corners: number): StreetField | undefined {
      for (let left = corners; left > 0; left--) {
        const top = queue.pop();
        if (!top) return { from };
        const [cost, corner] = top;
        if (cost > (steps.get(corner) as Step).cost) continue;
        for (const { lane, end } of around.get(corner) as { lane: number; end: boolean }[]) {
          const { length } = lanes[lane] as Lane;
          // A lane that ends here is followed forwards from its start, any other one backwards.
          const step = { cost: cost + (end ? length : AGAINST * length), lane, forward: end };
          reach(cornerOf(lane, !end), step);
        }
      }
      return undefined;
    }

    function from(x: number, z: number): StreetRoute | undefined {
      let best: { cost: number; join: Join; exit: number; next?: Step; to?: Join } | undefined;
      const offer = (way: NonNullable<typeof best>) => {
        if (way.cost < (best?.cost ?? Infinity)) best = way;
      };
      for (const join of joins(x, z)) {
        const { length } = lanes[join.lane] as Lane;
        for (const to of ends.filter(({ lane }) => lane === join.lane)) {
          const along = to.s - join.s;
          const cost = join.aside + to.aside + (along < 0 ? -AGAINST * along : along);
          offer({ cost, join, exit: to.s, to });
        }
        for (const end of [true, false]) {
          const next = steps.get(cornerOf(join.lane, end));
          if (!next) continue;
          const along = end ? length - join.s : AGAINST * join.s;
          offer({ cost: join.aside + along + next.cost, join, exit: end ? length : 0, next });
        }
      }
      if (!best) return undefined;
      const first = lanes[best.join.lane] as Lane;
      let limit = first.speed;
      const points = [{ x, z, limit }, ...stretch(first, best.join.s, best.exit)];
      for (let step = best.next; step;) {
        const lane = lanes[step.lane] as Lane;
        const start = step.forward ? 0 : lane.length;
        const end = step.to?.s ?? lane.length - start;
        points.push(...stretch(lane, start, end));
        limit = lane.speed;
        step = step.to ? undefined : steps.get(cornerOf(step.lane, step.forward));
      }
      points.push({ x: target.x, z: target.z, limit });
      return measured(points);
    }
    return { run };
  }

  return { search, toward: (target) => search(target).run(Infinity) as StreetField };
}
