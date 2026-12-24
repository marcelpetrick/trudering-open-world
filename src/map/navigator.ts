// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Keeps the route to the goal up to date (REQ-063, docs/tech.md B44): it builds the net, searches,
 * follows the player along the route and finds a new one when they leave it. All of that gets a
 * small share of each frame. It imports nothing from three.
 */
import { createBudget } from "./budget";
import type { Building, Network, Route, Search, Spot } from "./network";

export type Travel = "car" | "foot";

export interface NavigatorOptions {
  building: (travel: Travel) => Building;
  /** The name of the street at a place. */
  nameAt: (x: number, z: number) => string | undefined;
  /** Milliseconds. */
  now: () => number;
}

export interface NextStreet {
  readonly name: string;
  /** Metres to the first place in it. */
  readonly metres: number;
}

export interface Guide {
  /** Metres left. */
  readonly metres: number;
  /** The place on the route beside the player. */
  readonly at: Spot;
  /** The corners ahead, the goal last; the same list until a corner is passed. */
  readonly points: readonly Spot[];
  /** Undefined in the street of the goal, and until the names are read. */
  readonly next: NextStreet | undefined;
}

export interface Navigator {
  /** Call once per frame. Undefined without a goal and until the first route is found. */
  update(player: Spot, goal: Spot | undefined, travel: Travel): Guide | undefined;
}

/** Share of a frame for all of this (ms); a slow frame gives more. */
const BUDGET = 2;
/** A player farther from the route than this gets a new one (m). */
const OFF_ROUTE = 30;
/** Time between two new routes from the same search (ms). */
const PAUSE = 500;
/** The player is looked for on this much of the route ahead (m). */
const AHEAD = 150;
/** A place a metre farther ahead counts as this many metres farther away. */
const SKIP = 0.1;
/** Goals closer than this are the same goal (m). */
const SAME_GOAL = 1;
/** Distance between two looks at the street name (m). */
const STEP = 10;
/** A street on a shorter part of the route is only crossed (m). */
const CROSSED = 25;

interface Stretch {
  readonly name: string;
  readonly start: number;
}

/** The names along a route, without the streets that are only crossed. */
function stretches(names: readonly (string | undefined)[]): Stretch[] {
  const runs: { name: string; start: number; end: number }[] = [];
  names.forEach((name, index) => {
    if (name === undefined) return;
    const last = runs.at(-1);
    if (last?.name === name) last.end = index * STEP;
    else runs.push({ name, start: index * STEP, end: index * STEP });
  });
  return runs.filter(
    ({ start, end }, index) => end + STEP - start >= CROSSED || index === runs.length - 1,
  );
}

/** Follows one route: where the player is on it, what is left, and the streets on it. */
function createTrack({ points }: Route, nameAt: NavigatorOptions["nameAt"]) {
  const along = [0];
  points.forEach((point, k) => {
    const before = points[k - 1];
    if (before) {
      along.push((along[k - 1] as number) + Math.hypot(point.x - before.x, point.z - before.z));
    }
  });
  const length = along.at(-1) as number;
  /** Metres done, and the corner ahead. */
  let done = 0;
  let corner = 0;
  let ahead: readonly Spot[] = points;
  const names: (string | undefined)[] = [];
  let streets: Stretch[] | undefined;
  /** The first corner that the walk along the names has not reached. */
  let read = 0;

  /** The place s metres along the route, on the piece that ends at corner k. */
  const at = (s: number, k: number): Spot => {
    const before = Math.max(k - 1, 0);
    const from = points[before] as Spot;
    const to = points[k] as Spot;
    const span = (along[k] as number) - (along[before] as number);
    const t = span > 0 ? (s - (along[before] as number)) / span : 0;
    return { x: from.x + t * (to.x - from.x), z: from.z + t * (to.z - from.z) };
  };

  return {
    /** Reads one street name more; false when all are read. */
    readName(): boolean {
      if (streets) return false;
      const s = names.length * STEP;
      if (s > length) {
        streets = stretches(names);
        return false;
      }
      while ((along[read] as number) < s) read += 1;
      const place = at(s, read);
      names.push(nameAt(place.x, place.z));
      return true;
    },
    /** Moves the player on and returns how far they are from the route. */
    follow({ x, z }: Spot): number {
      const only = points[0] as Spot;
      if (points.length === 1) return Math.hypot(only.x - x, only.z - z);
      let best = { score: Infinity, aside: Infinity, s: done, corner };
      for (let k = Math.max(corner, 1); k < points.length; k++) {
        const low = Math.max(along[k - 1] as number, done);
        const high = along[k] as number;
        if (low > done + AHEAD) break;
        const a = points[k - 1] as Spot;
        const b = points[k] as Spot;
        const span = high - (along[k - 1] as number);
        const t = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (span * span);
        const s = Math.min(Math.max((along[k - 1] as number) + t * span, low), high);
        const place = at(s, k);
        const aside = Math.hypot(place.x - x, place.z - z);
        const score = aside + SKIP * (s - done);
        if (score < best.score) best = { score, aside, s, corner: k };
      }
      done = best.s;
      if (best.corner !== corner) {
        corner = best.corner;
        ahead = points.slice(corner);
      }
      return best.aside;
    },
    guide(aside: number): Guide {
      const here = streets?.findLast(({ start }) => start <= done);
      const next = streets?.find(({ name, start }) => start > done && name !== here?.name);
      return {
        metres: length - done + aside,
        at: at(done, corner),
        points: ahead,
        next: next && { name: next.name, metres: next.start - done },
      };
    },
  };
}

export function createNavigator({ building, nameAt, now }: NavigatorOptions): Navigator {
  const buildings: Partial<Record<Travel, Building>> = {};
  const networks: Partial<Record<Travel, Network>> = {};
  const budget = createBudget(now, BUDGET);
  let goal: Spot | undefined;
  let travel: Travel = "car";
  let search: Search | undefined;
  let track: ReturnType<typeof createTrack> | undefined;
  /** The track comes from another search than the one that runs. */
  let old = false;
  let found = -Infinity;

  /** Goes on with the net and the search until the time is up; true when both are ready. */
  function prepare(until: number): boolean {
    const more = () => now() < until;
    while (!networks[travel]) {
      const step = (buildings[travel] ??= building(travel)).next();
      if (step.done) networks[travel] = step.value;
      if (!more()) return false;
    }
    search ??= networks[travel]?.search(goal as Spot);
    return search?.run(more) === true;
  }

  return {
    update(player, wanted, way) {
      if (!wanted) {
        goal = search = track = undefined;
        return undefined;
      }
      if (!goal || Math.hypot(wanted.x - goal.x, wanted.z - goal.z) > SAME_GOAL) {
        goal = wanted;
        search = track = undefined;
      }
      if (way !== travel) {
        travel = way;
        search = undefined;
        old = true;
      }
      const until = budget();
      let aside = track?.follow(player) ?? 0;
      if (prepare(until)) {
        if (!track || old || (aside > OFF_ROUTE && now() - found >= PAUSE)) {
          const route = search?.from(player.x, player.z);
          track = route && createTrack(route, nameAt);
          aside = track?.follow(player) ?? 0;
          found = now();
          old = false;
        }
        while (now() < until && track?.readName());
      }
      return track?.guide(aside);
    },
  };
}
