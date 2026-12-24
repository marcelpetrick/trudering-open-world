// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Calling the car (REQ-071). It appears on a street out of view and drives up along the lanes of
 * the traffic to the player. Without such a way, or when it does not arrive in time, it appears
 * on the nearest free place. It never comes into a house, a fence, a tree, a car or a person.
 * Pure, in fixed 60 Hz steps: it moves the car itself, so nothing breaks and nothing is damaged.
 */
import { distanceToCar, type CarPose } from "../game/mode";
import { STEP } from "../game/walker";
import type { Box } from "../npc/collision";
import { lanePose, type Lane, type RoadGraph } from "../npc/graph";
import { createRoads } from "../police/route";
import { clearOfBoxes, type Solid } from "../police/space";
import { isBlocked, type CarCollisionGrid } from "./collision";
import type { VehicleSpec } from "./spec";

export const CALL = {
  /** A vehicle this near to the player needs no call, in metres. */
  near: 8,
  /** It appears this far from the player, in metres. */
  from: 25,
  to: 60,
  /** Gap between its body and the player where it stops, in metres. */
  stopGap: 0.8,
  stopWithin: 4,
  /** Top speed, acceleration and braking of the drive, in m/s and m/s². */
  top: 12,
  accel: 5,
  brake: 5,
  /** Longest drive, in seconds. */
  seconds: 12,
} as const;

/** Lengths of the way up the street that are tried, in metres. */
const WAYS = [45, 55, 35, 65, 75, 30, 25];
/** Moves along the lane from the nearest point to find where it can stop, in metres. */
const SHIFTS = [0, -1.5, -3, -4.5, 1.5, 3];
/** Gap between two tested places of a way, between two rings and two places of a ring (m). */
const SAMPLE = 1;
const RING = 1.5;
const ALONG_RING = 2;
/** Room that the driving car keeps from cars and people, in metres. */
const MARGIN = 0.3;

export type CallProblem = "police" | "indoors" | "air" | "towing" | "wreck" | "coming" | "near";

export const CALL_HINTS: Readonly<Record<CallProblem | "nowhere", string>> = {
  police: "Your car cannot come while the police hold you.",
  indoors: "Your car cannot come into a building. Go outside first.",
  air: "Come down first, then call your car.",
  towing: "Your car cannot come while it tows.",
  wreck: "Your car is a wreck. A new one waits at the start.",
  coming: "Your car is on its way.",
  near: "Your car is right here.",
  nowhere: "There is no room for your car here.",
};

export interface CallState {
  readonly police: boolean;
  readonly indoors: boolean;
  /** In the airplane or under the parachute. */
  readonly airborne: boolean;
  readonly towing: boolean;
  readonly wreck: boolean;
  readonly coming: boolean;
  /** From the player to the body of the vehicle, in metres. */
  readonly distance: number;
}

/** Why the car does not come now; undefined if it does. */
export function callProblem(now: CallState): CallProblem | undefined {
  if (now.police) return "police";
  if (now.indoors) return "indoors";
  if (now.airborne) return "air";
  if (now.towing) return "towing";
  if (now.wreck) return "wreck";
  if (now.coming) return "coming";
  return now.distance <= CALL.near ? "near" : undefined;
}

export interface CallWorld {
  readonly graph: RoadGraph;
  /** The vehicle that is called. */
  readonly spec: () => VehicleSpec;
  /** Houses, fences, trees, posts and parked cars, as a car meets them. */
  readonly grid: () => CarCollisionGrid;
  readonly contains: (x: number, z: number) => boolean;
  readonly inHouse: (x: number, z: number) => boolean;
  /** Cars and people that move or were moved, and the player. */
  readonly bodies: () => readonly (Box & Pick<Solid, "round">)[];
  /** True where the camera sees a car. */
  readonly seen: (x: number, z: number) => boolean;
}

export interface Arrival {
  readonly pose: CarPose;
  readonly speed: number;
  /** True once the car stands at the end of its way. */
  readonly arrived: boolean;
}

interface Point {
  readonly x: number;
  readonly z: number;
}

/** A way as a lane, so that lanePose reads it. */
type Way = Pick<Lane, "xs" | "zs" | "along" | "length">;
const poseOn = (way: Way, s: number) => lanePose(way as Lane, s);

const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function createCarCaller(world: CallWorld) {
  let roads: ReturnType<typeof createRoads> | undefined;
  const before: Lane[][] = [];
  let drive: { way: Way; s: number; speed: number; steps: number } | undefined;

  /** The lane graph is only sorted at the first call, so loading stays as fast. */
  function sorted() {
    if (roads) return roads;
    const { lanes } = world.graph;
    before.push(...lanes.map(() => []));
    for (const lane of lanes) for (const next of lane.next) before[next]?.push(lane);
    return (roads = createRoads(world.graph));
  }

  const size = () => ({ long: world.spec().length / 2, wide: world.spec().width / 2 });
  const clear = (pose: CarPose) => clearOfBoxes(world.bodies(), pose, MARGIN, size());

  /** True when the vehicle stands in nothing fixed at this pose. */
  function fits(pose: CarPose): boolean {
    const car = { x: pose.x, z: pose.z, heading: pose.heading, speed: 0, steerAngle: 0 };
    if (isBlocked(world.grid(), car, world.spec())) return false;
    const { long, wide } = size();
    const [sin, cos] = [Math.sin(pose.heading), Math.cos(pose.heading)];
    return [
      [0, 0],
      [long, wide],
      [long, -wide],
      [-long, wide],
      [-long, -wide],
    ].every(([along = 0, across = 0]) => {
      const x = pose.x + along * sin + across * cos;
      const z = pose.z + along * cos - across * sin;
      return world.contains(x, z) && !world.inHouse(x, z);
    });
  }

  /** The way of up to `metres` that ends at `s` on a lane, along the straightest lanes before it. */
  function wayTo(end: number, s: number, metres: number): Way {
    let lane = world.graph.lanes[end] as Lane;
    const points = [poseOn(lane, s) as Point];
    let [left, at] = [metres, s];
    for (;;) {
      for (let k = lane.xs.length - 1; k >= 0 && left > 0; k--) {
        const last = points.at(-1) as Point;
        const dx = (lane.xs[k] as number) - last.x;
        const dz = (lane.zs[k] as number) - last.z;
        const length = Math.hypot(dx, dz);
        if ((lane.along[k] as number) >= at || length === 0) continue;
        const share = Math.min(1, left / length);
        points.push({ x: last.x + dx * share, z: last.z + dz * share });
        left -= length * share;
      }
      const heading = poseOn(lane, 0).heading;
      const [previous] = (before[world.graph.lanes.indexOf(lane)] as Lane[]).toSorted(
        (a, b) =>
          turn(poseOn(a, a.length).heading, heading) - turn(poseOn(b, b.length).heading, heading),
      );
      if (left <= 0 || !previous) break;
      [lane, at] = [previous, Infinity];
    }
    points.reverse();
    const along = new Float64Array(points.length);
    points.forEach(({ x, z }, i) => {
      const last = points[i - 1];
      if (last) along[i] = (along[i - 1] as number) + Math.hypot(x - last.x, z - last.z);
    });
    return {
      xs: Float64Array.from(points, ({ x }) => x),
      zs: Float64Array.from(points, ({ z }) => z),
      along,
      length: along.at(-1) as number,
    };
  }

  /** True when a way starts far enough, out of view, and the vehicle gets along it. */
  function usable(way: Way, player: Point): boolean {
    const start = poseOn(way, 0);
    const gap = Math.hypot(start.x - player.x, start.z - player.z);
    if (gap < CALL.from || gap > CALL.to || world.seen(start.x, start.z)) return false;
    if (!clear(start)) return false;
    for (let s = 0; s < way.length; s += SAMPLE) if (!fits(poseOn(way, s))) return false;
    return true;
  }

  /** A way up a street that ends beside the player. */
  function route(player: Point): Way | undefined {
    const reach = CALL.stopWithin + world.spec().length / 2 + 1;
    for (const { lane, s } of sorted().near(player.x, player.z, reach)) {
      const { length } = world.graph.lanes[lane] as Lane;
      for (const shift of SHIFTS) {
        const at = Math.min(length, Math.max(0, s + shift));
        const stop = poseOn(world.graph.lanes[lane] as Lane, at);
        const gap = distanceToCar(player, stop, world.spec());
        if (gap < CALL.stopGap || gap > CALL.stopWithin || !fits(stop) || !clear(stop)) continue;
        for (const metres of WAYS) {
          const way = wayTo(lane, at, metres);
          if (usable(way, player)) return way;
        }
      }
    }
    return undefined;
  }

  /** The nearest free place to the player, along the street there if there is one. */
  function freeSpot(player: Point): CarPose | undefined {
    const street = sorted().near(player.x, player.z, CALL.to)[0]?.heading ?? 0;
    const bodies = world.bodies();
    for (let ring = 0; ring <= CALL.to; ring += RING) {
      const places = Math.max(1, Math.ceil((2 * Math.PI * ring) / ALONG_RING));
      for (let i = 0; i < places; i++) {
        const angle = (2 * Math.PI * i) / places;
        const x = player.x + ring * Math.sin(angle);
        const z = player.z + ring * Math.cos(angle);
        for (let quarter = 0; quarter < 4; quarter++) {
          const pose = { x, z, heading: street + (quarter * Math.PI) / 2 };
          if (distanceToCar(player, pose, world.spec()) < CALL.stopGap) continue;
          if (clearOfBoxes(bodies, pose, MARGIN, size()) && fits(pose)) return pose;
        }
      }
    }
    return undefined;
  }

  const stand = (pose: CarPose): Arrival => ({ pose, speed: 0, arrived: true });

  return {
    /** True while the car drives up. */
    get coming(): boolean {
      return drive !== undefined;
    },
    /** Where the car is now; undefined when there is no room for it. */
    call(player: Point): Arrival | undefined {
      const way = route(player);
      if (way) {
        drive = { way, s: 0, speed: 0, steps: 0 };
        return { pose: poseOn(way, 0), speed: 0, arrived: false };
      }
      const spot = freeSpot(player);
      return spot && stand(spot);
    },
    /** One fixed step of the drive; undefined while no car is on its way. */
    step(player: Point): Arrival | undefined {
      if (!drive) return undefined;
      const { way, s } = drive;
      const here = poseOn(way, s);
      const steps = drive.steps + 1;
      if (steps >= CALL.seconds / STEP) {
        drive = undefined;
        return stand(freeSpot(player) ?? here);
      }
      const braking = Math.sqrt(2 * CALL.brake * (way.length - s));
      const speed = Math.min(CALL.top, braking, drive.speed + CALL.accel * STEP);
      const next = Math.min(way.length, s + speed * STEP);
      const pose = poseOn(way, next);
      if (!clear(pose)) {
        // Somebody is in the way. Close to the player that is near enough.
        if (distanceToCar(player, here, world.spec()) <= CALL.stopWithin) {
          drive = undefined;
          return stand(here);
        }
        drive = { way, s, speed: 0, steps };
        return { pose: here, speed: 0, arrived: false };
      }
      if (next >= way.length) {
        drive = undefined;
        return stand(pose);
      }
      drive = { way, s: next, speed, steps };
      return { pose, speed, arrived: false };
    },
    /** Sends it away: it stays where it is. */
    cancel() {
      drive = undefined;
    },
  };
}

export type CarCaller = ReturnType<typeof createCarCaller>;
