// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: where something that the edge throws back comes down. The way back is about 100 m. A
 * street comes first, because it leads on; then any open place from which there is a way; then the
 * same farther inside the map. What stands still is asked at the start of the throw, and cars and
 * people again while it flies. Pure.
 */
import type { CarCollisionGrid } from "../car/collision";
import type { Box } from "../cars/collision";
import { clearOfBoxes, clearOfWalls, swept, type Solid } from "../police/space";
import { LINE, type Border, type Spot } from "./shape";

/** The way back that the owner asked for, and how much shorter or longer it may be (m). */
export const BACK = { best: 100, least: 80, most: 120 } as const;
/** Steps between two distances and two directions, and the widest turn from straight back. */
const STEP_BACK = 4;
const STEP_ASIDE = Math.PI / 45;
const MOST_ASIDE = Math.PI / 6;
/** Without a place there it goes on up to this far (m). */
const FARTHEST = 500;
/** One radian aside counts as much as so many metres. */
const ASIDE_COSTS = 60;
/** Nothing is nearer to the vehicle than this (m), so that it can turn and drive off. */
const MARGIN = 0.5;
/** Room (m) that it needs before or behind it where there is no street. */
const WAY_OUT = 14;
/** The place stays so far (m) inside the line, or the edge would throw again at once. */
const INSIDE = 20;
/** The ground under it rises by at most this share of its length: no ramp and no bank. */
const STEEPEST = 0.12;
/** Kept places: the first is the target, the others are for when somebody comes there. */
const SPARE = 16;
/** The kept places are so far apart (m). */
const APART = 4;
/** Room (m) to cars and people. */
const TO_BODIES = 0.6;

export interface Pose extends Spot {
  readonly heading: number;
}

export interface Size {
  /** Half the length and half the width (m). */
  readonly long: number;
  readonly wide: number;
}

export interface LandingWorld {
  readonly border: Border;
  readonly grid: CarCollisionGrid;
  readonly inHouse: (x: number, z: number) => boolean;
  readonly groundAt: (x: number, z: number) => number;
  readonly onStreet: (x: number, z: number) => boolean;
  /** No water is nearer to the place than so many metres. */
  readonly isDry: (x: number, z: number, radius: number) => boolean;
}

/** The turns of the vehicle that are tried, the one that it has first. */
const TURNS = [0, 1, -1, 2, -2, 3, -3, 4].map((eighth) => (eighth * Math.PI) / 4);

interface Way {
  readonly back: number;
  readonly aside: number;
}

/** All ways of these lengths, the best first. */
function ways(least: number, most: number): readonly Way[] {
  const found: (Way & { readonly cost: number })[] = [];
  const turns = Math.round(MOST_ASIDE / STEP_ASIDE);
  for (let back = least; back <= most; back += STEP_BACK)
    for (let turn = -turns; turn <= turns; turn++) {
      const aside = turn * STEP_ASIDE;
      const cost = Math.abs(back - BACK.best) + ASIDE_COSTS * Math.abs(aside);
      found.push({ back, aside, cost });
    }
  return found.sort((a, b) => a.cost - b.cost);
}
const NEAR = ways(BACK.least, BACK.most);
const FAR = ways(BACK.most + STEP_BACK, FARTHEST);

const CORNERS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** True when it stands in nothing at this pose, on level ground inside the map. */
function fits(world: LandingWorld, pose: Pose, size: Size): boolean {
  const { x, z, heading } = pose;
  if (world.border.depth(x, z) < LINE + INSIDE || world.inHouse(x, z)) return false;
  if (!world.isDry(x, z, Math.hypot(size.long, size.wide))) return false;
  if (!clearOfWalls(world.grid, pose, MARGIN, size)) return false;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const heights = CORNERS.map(([ahead, left]) => {
    const [along, across] = [ahead * size.long, left * size.wide];
    return world.groundAt(x + along * sin + across * cos, z + along * cos - across * sin);
  });
  return Math.max(...heights) - Math.min(...heights) <= 2 * STEEPEST * size.long + 0.15;
}

/** True when it can go straight on from there, ahead or back. */
function leadsOn({ grid, inHouse }: LandingWorld, { x, z, heading }: Pose, size: Size) {
  return [1, -1].some((way) => {
    const middle = way * (WAY_OUT / 2);
    const lane = {
      x: x + Math.sin(heading) * middle,
      z: z + Math.cos(heading) * middle,
      heading,
    };
    const long = size.long + WAY_OUT / 2;
    return clearOfWalls(grid, lane, 0, { long, wide: size.wide }) && !inHouse(lane.x, lane.z);
  });
}

/**
 * The places where it can come down, the best first; none only when there is no room in the whole
 * reach. `from` is where it stands now.
 */
export function landingPlaces(world: LandingWorld, from: Pose, size: Size): readonly Pose[] {
  const inward = world.border.inward(from.x, from.z);
  const search = (list: readonly Way[], good: (pose: Pose) => boolean, most: number) => {
    const found: Pose[] = [];
    for (const { back, aside } of list) {
      if (found.length >= most) break;
      const x = from.x + back * Math.sin(inward + aside);
      const z = from.z + back * Math.cos(inward + aside);
      if (found.some((one) => Math.hypot(one.x - x, one.z - z) < APART)) continue;
      const turn = TURNS.find((turn) => good({ x, z, heading: from.heading + turn }));
      if (turn !== undefined) found.push({ x, z, heading: from.heading + turn });
    }
    return found;
  };
  const street = (pose: Pose) => world.onStreet(pose.x, pose.z) && fits(world, pose, size);
  const open = (pose: Pose) => fits(world, pose, size) && leadsOn(world, pose, size);
  const near = search(NEAR, street, SPARE);
  if (near.length < SPARE) near.push(...search(NEAR, open, SPARE - near.length));
  if (near.length > 0) return near;
  const far = [...search(FAR, street, 1), ...search(FAR, open, 1)];
  return far.sort(
    (a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z),
  );
}

/** True when no car and nobody is there when it comes down in so many seconds. */
export function clearIn(
  pose: Pose,
  size: Size,
  bodies: readonly (Box & Pick<Solid, "speed" | "round">)[],
  seconds: number,
): boolean {
  const { x, z } = pose;
  const reach = size.long + size.wide;
  const near = bodies
    .filter((body) => {
      const way = reach + Math.abs(body.speed) * seconds + body.halfLength + body.halfWidth + 1;
      return Math.abs(body.x - x) < way && Math.abs(body.z - z) < way;
    })
    .map((body) => swept(body, seconds));
  return clearOfBoxes(near, pose, TO_BODIES, size);
}
