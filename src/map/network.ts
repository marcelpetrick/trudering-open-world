// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The shortest way over the streets (REQ-063, docs/tech.md B44). A vehicle follows the lanes in their
 * direction. On foot every street works both ways, and the sidewalks, footways and crossings count
 * too. One search starts at the goal and covers the whole net in slices; the way from any place is
 * then only looked up. The nets are built in steps, because the whole town takes longer than a
 * frame. It imports nothing from three.
 */
import type { Lane, WalkGraph } from "../npc/graph";

/** A place in the local frame: x east, z south, metres. */
export interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface Route {
  /** Length in metres, with the ways to and from the street. */
  readonly metres: number;
  /** From the start to the goal, both included. */
  readonly points: readonly Spot[];
}

export interface Search {
  /**
   * Goes on with the search while `more` says so; it asks once per few corners, and does at least
   * that many. Returns true when the search is through.
   */
  run(more: () => boolean): boolean;
  /** The way from a place to the goal; undefined before the search is through or without a way. */
  from(x: number, z: number): Route | undefined;
}

export interface Network {
  search(goal: Spot): Search;
}

/** Builds a net in steps far shorter than a millisecond, and returns it at the end. */
export type Building = Generator<undefined, Network, undefined>;

/**
 * A metre against a one-way street counts as this many. Such a way is taken only when there is no
 * other one, at the edge of the map where streets end.
 */
const WRONG_WAY = 1000;
/** Ways up to this much farther than the nearest one may also be the start or the end (m). */
const SIDE = 12;
/** A crossing or the end of a footway joins a street within this distance (m). */
const JOIN = 15;
/** Route points closer than this are one point (m). */
const SAME = 0.05;
/** Side of a cell of the grid that finds the ways near a place (m). */
const CELL = 50;
/** Beyond about this distance from the streets there is no route (m). */
const FAR = 10_000;
/** Corners between two looks at the clock. */
const SLICE = 8;

type Line = Pick<Lane, "xs" | "zs" | "along">;

/** A stretch of a line between two corners of the net. */
interface Way {
  readonly line: Line;
  readonly low: number;
  readonly high: number;
  readonly a: number;
  readonly b: number;
  /** A metre from b to a counts as this many. */
  readonly back: number;
}

/** The spot on a way at distance s along its line, that lies aside metres from a place. */
interface Join {
  readonly way: number;
  readonly s: number;
  readonly aside: number;
}

/** The nearest place on a line between two distances along it. */
function nearest({ xs, zs, along }: Line, low: number, high: number, x: number, z: number) {
  let best = { s: low, aside: Infinity };
  for (let k = 1; k < xs.length; k++) {
    const start = along[k - 1] as number;
    const end = along[k] as number;
    if (end < low || start > high) continue;
    const ax = xs[k - 1] as number;
    const az = zs[k - 1] as number;
    const dx = (xs[k] as number) - ax;
    const dz = (zs[k] as number) - az;
    const span = end - start;
    const share = span > 0 ? ((x - ax) * dx + (z - az) * dz) / (span * span) : 0;
    const s = Math.min(Math.max(start + share * span, start, low), end, high);
    const t = span > 0 ? (s - start) / span : 0;
    const aside = Math.hypot(ax + t * dx - x, az + t * dz - z);
    if (aside < best.aside) best = { s, aside };
  }
  return best;
}

/** The points of a line between two distances along it, in the direction of travel. */
function stretch({ xs, zs, along }: Line, from: number, to: number): Spot[] {
  const at = (s: number): Spot => {
    let k = 1;
    while (k < xs.length - 1 && (along[k] as number) < s) k++;
    const start = along[k - 1] as number;
    const span = (along[k] as number) - start;
    const t = span > 0 ? (s - start) / span : 0;
    const ax = xs[k - 1] as number;
    const az = zs[k - 1] as number;
    return { x: ax + t * ((xs[k] as number) - ax), z: az + t * ((zs[k] as number) - az) };
  };
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const points = [at(low)];
  along.forEach((s, k) => {
    if (s > low && s < high) points.push({ x: xs[k] as number, z: zs[k] as number });
  });
  points.push(at(high));
  return from <= to ? points : points.reverse();
}

/** Drops points on the spot of the one before and measures the rest. */
function measured(points: readonly Spot[]): Route {
  let metres = 0;
  const kept: Spot[] = [];
  for (const point of points) {
    const last = kept.at(-1);
    const step = last ? Math.hypot(point.x - last.x, point.z - last.z) : 0;
    if (last && step < SAME) continue;
    metres += step;
    kept.push(point);
  }
  return { metres, points: kept };
}

/** A binary heap of [cost, corner] pairs, the lowest cost first. */
function createQueue() {
  const items: (readonly [cost: number, corner: number])[] = [];
  const costOf = (at: number) => items[at]?.[0] ?? Infinity;
  return {
    push(cost: number, corner: number) {
      let at = items.length;
      while (at > 0 && costOf((at - 1) >> 1) > cost) {
        items[at] = items[(at - 1) >> 1] as (typeof items)[number];
        at = (at - 1) >> 1;
      }
      items[at] = [cost, corner];
    },
    pop() {
      const top = items[0];
      const last = items.pop();
      if (!last || items.length === 0) return top;
      let at = 0;
      for (;;) {
        const down = 2 * at + (costOf(2 * at + 2) < costOf(2 * at + 1) ? 2 : 1);
        if (costOf(down) >= last[0]) break;
        items[at] = items[down] as (typeof items)[number];
        at = down;
      }
      items[at] = last;
      return top;
    },
  };
}

/** Finds the lines near a place in a grid of square cells. */
function* createFinder(lines: readonly Line[]) {
  const cells = new Map<number, number[]>();
  const cell = (value: number) => Math.floor(value / CELL);
  const key = (cx: number, cz: number) => (cx + 32_768) * 65_536 + cz + 32_768;
  const all = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const [index, { xs, zs }] of lines.entries()) {
    yield;
    const minX = cell(xs.reduce((one, other) => Math.min(one, other)));
    const maxX = cell(xs.reduce((one, other) => Math.max(one, other)));
    const minZ = cell(zs.reduce((one, other) => Math.min(one, other)));
    const maxZ = cell(zs.reduce((one, other) => Math.max(one, other)));
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const there = cells.get(key(cx, cz));
        if (there) there.push(index);
        else cells.set(key(cx, cz), [index]);
      }
    }
    all.minX = Math.min(all.minX, minX);
    all.maxX = Math.max(all.maxX, maxX);
    all.minZ = Math.min(all.minZ, minZ);
    all.maxZ = Math.max(all.maxZ, maxZ);
  }
  /** Every line within reach of a place, and some farther ones. */
  return (x: number, z: number, reach: number): Set<number> => {
    const found = new Set<number>();
    for (
      let cx = Math.max(all.minX, cell(x - reach));
      cx <= Math.min(all.maxX, cell(x + reach));
      cx++
    ) {
      for (
        let cz = Math.max(all.minZ, cell(z - reach));
        cz <= Math.min(all.maxZ, cell(z + reach));
        cz++
      ) {
        for (const index of cells.get(key(cx, cz)) ?? []) found.add(index);
      }
    }
    return found;
  };
}

/** Joins corners to groups: `join` makes two groups one, `root` names the group of a corner. */
function createGroups(size: number) {
  const parent = Array.from({ length: size }, (_, corner) => corner);
  const root = (corner: number): number => {
    let top = corner;
    while (parent[top] !== top) top = parent[top] as number;
    parent[corner] = top;
    return top;
  };
  return {
    root,
    join(one: number, other: number) {
      parent[root(one)] = root(other);
    },
  };
}

/**
 * The longest connected part of the net. A path without a joint to the rest is left out, so a place
 * on it is reached from the nearest street in a straight line.
 */
function* connected(all: readonly Way[], corners: number) {
  const groups = createGroups(corners);
  for (const { a, b } of all) {
    yield;
    groups.join(a, b);
  }
  const lengths = new Float64Array(corners);
  let longest = 0;
  for (const { a, low, high } of all) {
    yield;
    const group = groups.root(a);
    lengths[group] = (lengths[group] as number) + high - low;
    if (lengths[group] > (lengths[longest] as number)) longest = group;
  }
  const kept: Way[] = [];
  for (const way of all) {
    yield;
    if (groups.root(way.a) === longest) kept.push(way);
  }
  return kept;
}

function* createNetwork(all: readonly Way[], corners: number): Building {
  const ways = yield* connected(all, corners);
  /** The ways that start or end at each corner. */
  const around: number[][] = Array.from({ length: corners }, () => []);
  for (const [index, { a, b }] of ways.entries()) {
    yield;
    around[a]?.push(index);
    around[b]?.push(index);
  }
  const near = yield* createFinder(ways.map(({ line }) => line));

  /** The nearest way and every other one within SIDE of its distance. */
  function joins(x: number, z: number): Join[] {
    for (let reach = CELL; reach < FAR; reach *= 2) {
      let least = Infinity;
      const found: Join[] = [];
      for (const way of near(x, z, reach)) {
        const { line, low, high } = ways[way] as Way;
        const { s, aside } = nearest(line, low, high, x, z);
        least = Math.min(least, aside);
        found.push({ way, s, aside });
      }
      if (least + SIDE <= reach) return found.filter(({ aside }) => aside <= least + SIDE);
    }
    return [];
  }

  function search(goal: Spot): Search {
    const ends = joins(goal.x, goal.z);
    const costs = new Float64Array(corners).fill(Infinity);
    /** The way to follow from each corner; the goal lies on it when `to` is set. */
    const steps: { way: number; forward: boolean; to: Join | undefined }[] = [];
    const queue = createQueue();
    let through = false;
    const reach = (corner: number, cost: number, way: number, forward: boolean, to?: Join) => {
      if (cost >= (costs[corner] as number)) return;
      costs[corner] = cost;
      steps[corner] = { way, forward, to };
      queue.push(cost, corner);
    };
    for (const to of ends) {
      const { low, high, a, b, back } = ways[to.way] as Way;
      reach(a, to.aside + (to.s - low), to.way, true, to);
      reach(b, to.aside + back * (high - to.s), to.way, false, to);
    }

    function run(more: () => boolean): boolean {
      while (!through) {
        for (let count = 0; count < SLICE; count++) {
          const top = queue.pop();
          if (!top) return (through = true);
          const [cost, corner] = top;
          if (cost > (costs[corner] as number)) continue;
          for (const way of around[corner] as number[]) {
            const { low, high, a, b, back } = ways[way] as Way;
            // The brackets matter: a way of no length must not get cheaper by rounding.
            if (b === corner) reach(a, cost + (high - low), way, true);
            if (a === corner) reach(b, cost + back * (high - low), way, false);
          }
        }
        if (!more()) return false;
      }
      return true;
    }

    function from(x: number, z: number): Route | undefined {
      if (!through) return undefined;
      let best = { cost: Infinity, start: { way: 0, s: 0, aside: 0 }, exit: 0, corner: -1 };
      for (const start of joins(x, z)) {
        const { low, high, a, b, back } = ways[start.way] as Way;
        const offer = (cost: number, exit: number, corner: number) => {
          if (start.aside + cost < best.cost) {
            best = { cost: start.aside + cost, start, exit, corner };
          }
        };
        for (const to of ends) {
          if (to.way !== start.way) continue;
          const along = to.s - start.s;
          offer(to.aside + (along < 0 ? -back * along : along), to.s, -1);
        }
        offer(high - start.s + (costs[b] as number), high, b);
        offer(back * (start.s - low) + (costs[a] as number), low, a);
      }
      if (best.cost === Infinity) return undefined;
      const { line } = ways[best.start.way] as Way;
      const points: Spot[] = [{ x, z }, ...stretch(line, best.start.s, best.exit)];
      let { corner } = best;
      while (corner >= 0) {
        const { way, forward, to } = steps[corner] as (typeof steps)[number];
        const { line: next, low, high, a, b } = ways[way] as Way;
        points.push(...stretch(next, forward ? low : high, to?.s ?? (forward ? high : low)));
        corner = to ? -1 : forward ? b : a;
      }
      points.push({ x: goal.x, z: goal.z });
      return measured(points);
    }

    return { run, from };
  }

  return { search };
}

/** Joins the end of each lane with the start of the lanes that follow it. */
function laneCorners(lanes: readonly Lane[]): (lane: number, end: 0 | 1) => number {
  const groups = createGroups(2 * lanes.length);
  lanes.forEach(({ next }, index) => {
    for (const follower of next) groups.join(2 * index + 1, 2 * follower);
  });
  return (lane, end) => groups.root(2 * lane + end);
}

/** The streets for a vehicle: each lane in its direction. */
export function carNetwork(lanes: readonly Lane[]): Building {
  const cornerOf = laneCorners(lanes);
  const ways = lanes.map((line, index) => ({
    line,
    low: 0,
    high: line.length,
    a: cornerOf(index, 0),
    b: cornerOf(index, 1),
    back: WRONG_WAY,
  }));
  return createNetwork(ways, 2 * lanes.length);
}

/** A straight line between two places. */
function straight(ax: number, az: number, bx: number, bz: number): Line {
  return {
    xs: Float64Array.of(ax, bx),
    zs: Float64Array.of(az, bz),
    along: Float64Array.of(0, Math.hypot(bx - ax, bz - az)),
  };
}

/**
 * The streets and paths on foot: each lane both ways, and the sidewalks, footways and crossings. A
 * path joins the street beside it at its crossings and at its ends.
 */
export function* footNetwork(lanes: readonly Lane[], walk: WalkGraph): Building {
  const { xs, zs, edges, links } = walk;
  const cornerOf = laneCorners(lanes);
  // The corners: two per lane, then one per point of a path, then one per joint on a lane.
  const firstPath = 2 * lanes.length;
  let corners = firstPath + xs.length;
  const ways: Way[] = [];
  const add = (line: Line, a: number, b: number, low = 0, high = line.along.at(-1) as number) =>
    ways.push({ line, low, high, a, b, back: 1 });

  // Turn links lie inside a junction; a path joins the lanes before and after it.
  const streets = lanes.flatMap((lane, index) => (lane.junction ? [] : [index]));
  const near = yield* createFinder(streets.map((index) => lanes[index] as Lane));
  const joints = lanes.map((): { s: number; corner: number }[] => []);
  for (const [point, ends] of links.entries()) {
    const joining = ends.length === 1 || ends.some((edge) => edges[edge]?.crossing);
    if (!joining) continue;
    yield;
    const x = xs[point] as number;
    const z = zs[point] as number;
    let best = { lane: -1, s: 0, aside: JOIN };
    for (const found of near(x, z, JOIN)) {
      const index = streets[found] as number;
      const lane = lanes[index] as Lane;
      const { s, aside } = nearest(lane, 0, lane.length, x, z);
      if (aside < best.aside) best = { lane: index, s, aside };
    }
    const lane = lanes[best.lane];
    if (!lane) continue;
    const corner = corners++;
    joints[best.lane]?.push({ s: best.s, corner });
    const [spot] = stretch(lane, best.s, best.s) as [Spot];
    add(straight(x, z, spot.x, spot.z), firstPath + point, corner);
  }

  for (const [index, lane] of lanes.entries()) {
    yield;
    let start = { s: 0, corner: cornerOf(index, 0) };
    const cuts = (joints[index] as (typeof start)[]).toSorted((one, other) => one.s - other.s);
    for (const cut of [...cuts, { s: lane.length, corner: cornerOf(index, 1) }]) {
      add(lane, start.corner, cut.corner, start.s, cut.s);
      start = cut;
    }
  }
  for (const { a, b } of edges) {
    yield;
    const line = straight(xs[a] as number, zs[a] as number, xs[b] as number, zs[b] as number);
    add(line, firstPath + a, firstPath + b);
  }
  return yield* createNetwork(ways, corners);
}
