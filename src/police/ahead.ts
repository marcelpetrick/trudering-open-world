// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What a police car (REQ-051) asks about people and traffic in every step: whom it would push, and
 * who is ahead on its way. Most of them are far away, so the cheap distance comes first (REQ-073).
 */
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "../npc/graph";
import { apart } from "./footpath";
import type { Leg } from "./route";
import { POLICE } from "./rules";
import { gapToBody, HALF_LENGTH, HALF_WIDTH, type Solid } from "./space";

/** The end of a lane and the start of the next one are at most this far (m) apart. */
const LANE_GAP = 2;
/** Room for rounding, as a share of the squared distance. */
const ROUNDING = 1 + 1e-9;

/** True when the car at a pose touches one of the bodies, and deeper than it did before. */
export function pushesInto(bodies: readonly Solid[], car: Pose, before: Pose): boolean {
  return bodies.some((body) => {
    const reach = HALF_LENGTH + HALF_WIDTH + body.halfLength + body.halfWidth;
    if ((body.x - car.x) ** 2 + (body.z - car.z) ** 2 > reach * reach) return false;
    const gap = gapToBody(body, car);
    return gap < 0 && gap < gapToBody(body, before);
  });
}

/** A car ahead on the way: the free gap to it and its speed along the way. */
export interface Ahead {
  readonly box: Solid;
  readonly gap: number;
  readonly speed: number;
}

/** The place on a lane that is the nearest one to a body. */
interface OnLane {
  readonly s: number;
  readonly offset: number;
  readonly heading: number;
  /** Distance from the body to that place. */
  readonly away: number;
}

/** The places of a body on the lanes, as long as it is at (x, z). */
interface Places {
  readonly x: number;
  readonly z: number;
  readonly lanes: Map<number, OnLane>;
}

/** All cars of a chase look with the same one, so each body is looked up once on each lane. */
export function createLookAhead({ lanes }: Pick<RoadGraph, "lanes">) {
  const known = new WeakMap<Solid, Places>();

  function placesOf(box: Solid): Places["lanes"] {
    const last = known.get(box);
    if (last?.x === box.x && last.z === box.z) return last.lanes;
    const places: Places = { x: box.x, z: box.z, lanes: new Map() };
    known.set(box, places);
    return places.lanes;
  }

  function placeOn(places: Places["lanes"], index: number, box: Solid): OnLane {
    let place = places.get(index);
    if (!place) {
      const lane = lanes[index] as Lane;
      const { s, offset } = nearestOnLane(lane, box.x, box.z);
      const pose = lanePose(lane, s);
      place = { s, offset, heading: pose.heading, away: apart(box, pose) };
      places.set(index, place);
    }
    return place;
  }

  /**
   * The nearest box within `from`..`to` metres along the way that stands or drives where the
   * car would, `shift` metres to the left of the lane.
   */
  return function boxAhead(
    legs: readonly Leg[],
    boxes: readonly Solid[],
    shift: number,
    from: number,
    to: number,
  ): Ahead | undefined {
    let found: Ahead | undefined;
    const own = legs[0] as Leg;
    // The way is never shorter than the straight line, so what is farther away is not on it.
    const here = lanePose(lanes[own.lane] as Lane, -own.start);
    const reach = Math.max(-from, to) + Math.abs(shift) + HALF_WIDTH + POLICE.sideGap + LANE_GAP;
    for (const box of boxes) {
      const most = reach + 2 * (box.halfLength + box.halfWidth);
      // The squares leave out nearly all of them. At the edge the exact distance decides.
      if ((box.x - here.x) ** 2 + (box.z - here.z) ** 2 > most * most * ROUNDING) continue;
      if (apart(box, here) > most) continue;
      const places = placesOf(box);
      for (const { lane, start } of legs) {
        const { s, offset, heading, away } = placeOn(places, lane, box);
        const at = start + s;
        const turn = box.heading - heading;
        const sin = Math.abs(Math.sin(turn));
        const cos = Math.abs(Math.cos(turn));
        const long = box.halfLength * cos + box.halfWidth * sin;
        const wide = box.halfLength * sin + box.halfWidth * cos;
        // A box beyond the end of the lane is not on it.
        if (away > Math.abs(offset) + long) continue;
        if (Math.abs(-offset - shift) >= wide + HALF_WIDTH + POLICE.sideGap) continue;
        if (at < from || at > to) continue;
        const gap = at - long - HALF_LENGTH;
        if (!found || gap < found.gap) found = { box, gap, speed: box.speed * Math.cos(turn) };
      }
    }
    return found;
  };
}
