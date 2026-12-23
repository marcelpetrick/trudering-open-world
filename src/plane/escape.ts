// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The way out of a pocket (REQ-057). Between a wall, a crown and the ground there can be no free
 * place ahead at all. The airplane remembers the last free places of its way. When it hangs while
 * the player flies ahead, it goes back along them, which is always possible.
 */

/** Free places kept, and the shortest gap between two of them, in metres. */
const PLACES = 64;
const GAP = 0.35;
/**
 * The airplane hangs when it stays this near (m, at full stick) for this many steps. From rest it
 * gets this far in 11 steps. A corner that throws it to and fro is wider than a few centimetres.
 */
const HANG_RANGE = 0.6;
const HANG_STEPS = 14;
/** Length of the way back, in metres. */
const WAY_BACK = 3;

export interface Place {
  x: number;
  y: number;
  z: number;
}

export interface Trail {
  /** x, y and z of the places, used as a ring; `count` places are valid, the last is at `end`. */
  readonly places: Float64Array;
  end: number;
  count: number;
  /** Where the airplane was when it last got on, and the steps since. */
  readonly mark: Place;
  waited: number;
  /** Metres left of the way back; 0 while it flies normally. */
  back: number;
}

export function newTrail(x: number, y: number, z: number): Trail {
  const places = new Float64Array(3 * PLACES);
  places.set([x, y, z]);
  return { places, end: 0, count: 1, mark: { x, y, z }, waited: 0, back: 0 };
}

/** Distance between two places, in metres. */
export const gapTo = (a: Place, b: Place) => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
};

const newest = { x: 0, y: 0, z: 0 };
/** The newest place of the trail; the same object each time. */
export function lastPlace({ places, end }: Trail): Readonly<Place> {
  newest.x = places[3 * end] as number;
  newest.y = places[3 * end + 1] as number;
  newest.z = places[3 * end + 2] as number;
  return newest;
}

/**
 * Keeps the free place `from` before the airplane moves on to `to`. Two places next to each other
 * on the trail are never further apart than one move, so nothing solid lies between them.
 */
export function keepPlace(trail: Trail, from: Place, to: Place): void {
  const last = lastPlace(trail);
  if (gapTo(last, to) <= GAP || gapTo(last, from) === 0) return;
  trail.end = (trail.end + 1) % PLACES;
  trail.count = Math.min(PLACES, trail.count + 1);
  trail.places[3 * trail.end] = from.x;
  trail.places[3 * trail.end + 1] = from.y;
  trail.places[3 * trail.end + 2] = from.z;
}

/** Takes the newest place off the trail; the oldest one stays. */
export function dropPlace(trail: Trail): void {
  if (trail.count === 1) return;
  trail.count--;
  trail.end = (trail.end + PLACES - 1) % PLACES;
}

/** Call once per step: starts the way back when the airplane hangs while it should fly ahead. */
export function watch(trail: Trail, at: Place, ahead: number): void {
  if (ahead <= 0) {
    trail.waited = 0;
    trail.back = 0;
    return;
  }
  if (trail.back > 0) return;
  const { mark } = trail;
  if (trail.waited === 0 || gapTo(mark, at) > HANG_RANGE * ahead) {
    mark.x = at.x;
    mark.y = at.y;
    mark.z = at.z;
    trail.waited = 1;
  } else if (++trail.waited > HANG_STEPS) {
    trail.waited = 0;
    trail.back = WAY_BACK;
  }
}
