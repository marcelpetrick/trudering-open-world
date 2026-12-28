// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where a bus must stand to serve a stop (REQ-090): the lane beside it, its zone and the doors of the
 * bus. Pure.
 */
import { bus as BUS } from "../car/busSpec";
import { lanePose, type Lane, type Pose } from "../npc/graph";
import type { Spot } from "../police/footpath";
import type { Roads } from "../police/route";
import type { BusStopRecord } from "../street/furniture";

/** Lengths in metres; first guesses for the owner to judge (A-90). */
export const ZONE = {
  /** The front door is at most this far before or behind the stop. */
  along: 6,
  /** The side of the bus may reach this far over the stop. */
  over: 1.5,
  /** From the side of the bus to the stop: this much more than from the lane, and at least `least`. */
  more: 1.5,
  least: 3.5,
  /** The same limit where no lane leads past the stop. */
  alone: 4,
  /** The bus looks along the road: the cosine of the angle is above this. */
  facing: 0.7,
  /** A stop is left when the front door is farther than this outside the zone. */
  left: 2,
} as const;
/** A lane belongs to a stop up to this far away, when its right side looks at the stop. */
const LANE_REACH = 14;
const LANE_FACING = 0.8;

const SIDE = BUS.width / 2;
/** The middle of the front door and of the middle door before the middle of the bus (car/bus.ts). */
export const DOORS = [BUS.exit.along, -0.3] as const;
export type Door = 0 | 1;

export type StopSite = Pick<BusStopRecord, "x" | "z" | "heading">;

/** The place on a lane that is nearest to a stop. */
export interface Berth extends Pose {
  readonly lane: number;
  readonly s: number;
  /** From there to the stop. */
  readonly gap: number;
}

export interface Stop extends Spot {
  /** Along the road, with the stop on the right: 0 faces +z, as for cars. */
  readonly road: number;
  /** Undefined when no lane leads past it: nobody waits there, but riders with a way out get off. */
  readonly berth: Berth | undefined;
  /** The side of the bus is at most this far from the stop. */
  readonly reach: number;
}

/** The part of (dx, dz) along a heading, and the part to its right. */
export function split(dx: number, dz: number, heading: number) {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return { ahead: dx * sin + dz * cos, right: dz * sin - dx * cos };
}

/** The stops of the map, in their order. `roads` are those of the lanes (police/route.ts). */
export function createStops(
  sites: readonly StopSite[],
  roads: Pick<Roads, "near">,
  lanes: readonly Lane[],
): Stop[] {
  return sites.map(({ x, z, heading }) => {
    // The heading of a stop runs from +x to +z and points away from the road, to the right of the bus.
    const road = Math.atan2(Math.sin(heading), -Math.cos(heading));
    const beside = roads.near(x, z, LANE_REACH).find((lane) => {
      const { x: laneX, z: laneZ } = lanePose(lanes[lane.lane] as Lane, lane.s);
      return (
        Math.cos(lane.heading - road) > LANE_FACING &&
        split(x - laneX, z - laneZ, lane.heading).right > 0
      );
    });
    if (!beside) return { x, z, road, berth: undefined, reach: ZONE.alone };
    const { lane, s, gap } = beside;
    const berth = { ...lanePose(lanes[lane] as Lane, s), lane, s, gap };
    const reach = Math.max(ZONE.least, gap - SIDE + ZONE.more);
    return { x, z, road: berth.heading, berth, reach };
  });
}

/** The place so far (m) ahead of a pose and to its right: the way back from `split`. */
export function besidePose({ x, z, heading }: Pose, ahead: number, right: number): Spot {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return { x: x - right * cos + ahead * sin, z: z + right * sin + ahead * cos };
}

/** The place `gap` metres beside a door of the bus. */
export const doorSpot = (bus: Pose, door: Door, gap: number): Spot =>
  besidePose(bus, DOORS[door], SIDE + gap);

/** The bus on the middle of the lane with its front door at the stop. */
export function berthAt({ x, z, heading }: Berth): Pose {
  const back = DOORS[0];
  return { x: x - back * Math.sin(heading), z: z - back * Math.cos(heading), heading };
}

/** How far the stop is from the front door along the road, and from the side of the bus. */
function fromDoor(stop: Stop, bus: Pose) {
  const door = doorSpot(bus, 0, 0);
  return split(stop.x - door.x, stop.z - door.z, stop.road);
}

/** How far (m) the front door is outside the zone of a stop: 0 inside. */
export function outside(stop: Stop, bus: Pose): number {
  const { ahead, right } = fromDoor(stop, bus);
  const along = Math.max(0, Math.abs(ahead) - ZONE.along);
  const aside = Math.max(0, -ZONE.over - right, right - stop.reach);
  return Math.hypot(along, aside);
}

/** The number of the stop that a bus at this place serves: the nearest one with it in its zone. */
export function zoneAt(stops: readonly Stop[], bus: Pose): number | undefined {
  let best: number | undefined;
  let least = Infinity;
  stops.forEach((stop, index) => {
    if (Math.cos(bus.heading - stop.road) <= ZONE.facing || outside(stop, bus) > 0) return;
    const { ahead, right } = fromDoor(stop, bus);
    const away = Math.hypot(ahead, right);
    if (away >= least) return;
    best = index;
    least = away;
  });
  return best;
}
