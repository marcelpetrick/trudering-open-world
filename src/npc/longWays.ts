// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: the ways of a long vehicle on the lane graph. Its two axles follow the lane, so its ends
 * swing out in a bend. It takes only links on which it stays on the carriageway and off the lanes of
 * others, and only lanes from which such a way goes on for ever: it never stands where it cannot turn.
 */
import { allAtOnce, type Steps } from "../guard/steps";
import type { RoadSurface } from "../roads/height";
import { lanePose, nearestOnLane, type Lane, type Pose, type RoadGraph } from "./graph";

/** A long vehicle: half its size, and its axles in metres ahead of its middle. */
export interface LongBody {
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly front: number;
  readonly rear: number;
}

export type SurfaceAt = (x: number, z: number) => RoadSurface;

/** The part of a vehicle that is no farther than this (m) from the middle of its lane is in its lane. */
const OWN_LANE = 1.6;
/** Its ends may swing this far (m) over the edge of the carriageway. */
const OVERHANG = 1.25;
/** It keeps this far (m) from the middle of a lane of others: half the width of a car. */
const OTHERS = 0.95;
/** Others wait this far (m) or more before the end of their lane. */
const WAIT_GAP = 1.5;
/** Its way is looked at in steps of this length (m), and from so far (m) before and behind the link. */
const STEP = 1;
const RUN_UP = 4;
/** A lane comes towards another one when their headings differ by more than about 143 degrees. */
const COMES = -0.8;
/** The places of its outline, as shares of its half size: to the left and ahead. */
const OUTLINE = [-1, -0.5, 0, 0.5, 1].flatMap((along) => [
  [1, along],
  [-1, along],
]) as readonly (readonly [number, number])[];

/** The place so far (m) along lanes that follow each other; beyond them, their nearer end. */
export function placeOn(lanes: readonly Lane[], s: number): Pose {
  let left = s;
  const last = lanes.length - 1;
  let k = 0;
  while (k < last && left > (lanes[k] as Lane).length) left -= (lanes[k++] as Lane).length;
  return lanePose(lanes[k] as Lane, left);
}

/** The same, but before the first lane it is on the straight line that leads to it. */
export function placeFrom(lanes: readonly Lane[], s: number): Pose {
  const { x, z, heading } = placeOn(lanes, s);
  const before = Math.min(s, 0);
  return { x: x + before * Math.sin(heading), z: z + before * Math.cos(heading), heading };
}

/** The pose of a long vehicle whose middle is so far (m) along these lanes: both axles are on them. */
export function longPose(
  lanes: readonly Lane[],
  s: number,
  { front, rear }: Pick<LongBody, "front" | "rear">,
  axleAt = placeOn,
): Pose {
  const [a, b] = [axleAt(lanes, s + front), axleAt(lanes, s + rear)];
  const heading = Math.atan2(a.x - b.x, a.z - b.z);
  return { x: b.x - rear * Math.sin(heading), z: b.z - rear * Math.cos(heading), heading };
}

/** The place of the lanes that is nearest to a point, and how far (m) it is. */
function nearestOf(lanes: readonly Lane[], x: number, z: number) {
  let best = { x, z, away: Infinity };
  for (const lane of lanes) {
    const at = lanePose(lane, nearestOnLane(lane, x, z).s);
    const away = Math.hypot(at.x - x, at.z - z);
    if (away < best.away) best = { x: at.x, z: at.z, away };
  }
  return best;
}

/** The lanes that end at each node. */
function approachesOf({ lanes }: RoadGraph) {
  const approaches = new Map<number, number[]>();
  lanes.forEach(({ junction, node }, index) => {
    if (junction) return;
    const known = approaches.get(node);
    if (known) known.push(index);
    else approaches.set(node, [index]);
  });
  return approaches;
}

/** True when a long vehicle can take this turn link. */
function fits(
  graph: RoadGraph,
  link: Lane,
  approaches: ReadonlyMap<number, readonly number[]>,
  body: LongBody,
  surfaceAt: SurfaceAt,
): boolean {
  const { lanes } = graph;
  const from = lanes[link.from] as Lane;
  const to = link.next[0] as number;
  const way = [from, link, lanes[to] as Lane];
  const own = lanePose(from, from.length).heading;
  const beside = (approaches.get(link.node) as readonly number[]).filter(
    (at) => at !== link.from && at !== to,
  );
  /** True when the point is on a lane on which others wait at this junction or come from it. */
  const meets = (x: number, z: number) => {
    const isOn = (at: number, end: number, comes: boolean) => {
      const lane = lanes[at] as Lane;
      const { s, offset } = nearestOnLane(lane, x, z);
      if (s <= 0 || s >= lane.length - end || Math.abs(offset) >= OTHERS) return false;
      return !comes || Math.cos(lanePose(lane, s).heading - own) < COMES;
    };
    const waits = beside.some((at) => isOn(at, WAIT_GAP, false));
    if (waits) return true;
    const exits = beside.flatMap((at) =>
      (lanes[at] as Lane).next.flatMap((turn) => (lanes[turn] as Lane).next),
    );
    return exits.some((at) => at !== to && isOn(at, 0, true));
  };
  for (let s = from.length - RUN_UP; s <= from.length + link.length + RUN_UP; s += STEP) {
    const pose = longPose(way, s, body);
    const [sin, cos] = [Math.sin(pose.heading), Math.cos(pose.heading)];
    for (const [left, ahead] of OUTLINE) {
      const [side, along] = [left * body.halfWidth, ahead * body.halfLength];
      const [x, z] = [pose.x + along * sin + side * cos, pose.z + along * cos - side * sin];
      const near = nearestOf(way, x, z);
      if (near.away <= OWN_LANE) continue;
      const back = OVERHANG / near.away;
      const [inX, inZ] = [x + (near.x - x) * back, z + (near.z - z) * back];
      // At the edge of the map there is no carriageway, also not under the other cars.
      const paved = surfaceAt(near.x, near.z) === "carriageway";
      if (paved && surfaceAt(inX, inZ) !== "carriageway") return false;
      if (meets(x, z)) return false;
    }
  }
  return true;
}

/**
 * The lanes and links that a long vehicle uses. From each of them a way goes on, so nobody drives into
 * a street without a way out.
 */
export const longWays = (graph: RoadGraph, body: LongBody, surfaceAt?: SurfaceAt) =>
  allAtOnce(longWaySteps(graph, body, surfaceAt));

/** The same in steps of about a millisecond, for the idle time after the start (REQ-073). */
export function* longWaySteps(
  graph: RoadGraph,
  body: LongBody,
  surfaceAt: SurfaceAt = () => "carriageway",
): Steps<ReadonlySet<number>> {
  const { lanes } = graph;
  const approaches = approachesOf(graph);
  const open = new Set<number>();
  for (const [index, lane] of lanes.entries()) {
    const { junction, from, next } = lane;
    const known = !junction || (from >= 0 && next.length > 0);
    if (known && (!junction || fits(graph, lane, approaches, body, surfaceAt))) open.add(index);
    if (junction) yield;
  }
  let before: number;
  do {
    before = open.size;
    for (const index of open)
      if (!(lanes[index] as Lane).next.some((on) => open.has(on))) open.delete(index);
  } while (open.size < before);
  return open;
}
