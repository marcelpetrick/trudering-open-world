// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Calling the car (REQ-071). It appears on a street out of view and drives up along the lanes of
 * the traffic to the player. Without such a way, or when it does not arrive in time, it appears
 * on the nearest free place (freePlace.ts). It never comes into a house, a fence, a tree, a car or a
 * person. Pure, in fixed 60 Hz steps: it moves the car itself, so nothing breaks and nothing is
 * damaged. A search through a narrow place takes many tries, so each picture makes only some of them
 * (REQ-073). The usual call has its answer at once.
 */
import { distanceToCar, type CarPose } from "./mode";
import { STEP } from "./walker";
import { lanePose, type Lane } from "../npc/graph";
import { clearOfBoxes, clearOfWalls, type Solid } from "../police/space";
import { hasRoom } from "../car/collision";
import type { VehicleSpec } from "../car/spec";
import type { Steps } from "../guard/steps";
import { standsFree } from "./freePlace";
import type { Parking } from "./parking";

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
/** Gap between two tested places of a way, in metres. */
const SAMPLE = 1;
/** Room that the driving car keeps from cars and people, in metres. */
const MARGIN = 0.3;

/** The player reads why: `say().call`. */
export type CallProblem = "police" | "indoors" | "air" | "towing" | "wreck" | "coming" | "near";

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
  /** The vehicle that is called. */
  readonly spec: () => VehicleSpec;
  /** Where it can stand, and what it meets on its way. */
  readonly parking: Pick<Parking, "world" | "search" | "goOn">;
  readonly contains: (x: number, z: number) => boolean;
  /** Cars and people that move or were moved, and the player. */
  readonly bodies: () => readonly Solid[];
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

interface Drive {
  readonly way: Way;
  readonly s: number;
  readonly speed: number;
  readonly steps: number;
}

const poseOn = (way: Way, s: number) => lanePose(way as Lane, s);

const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function createCarCaller(world: CallWorld) {
  const { parking } = world;
  const { roads, lanes, inHouse, grid } = parking.world;
  /** The lanes that lead into each lane, by index. */
  const before: number[][] = lanes.map(() => []);
  lanes.forEach(({ next }, k) => {
    for (const to of next) before[to]?.push(k);
  });
  let drive: Drive | undefined;
  let search: Steps<Arrival> | undefined;
  /** The cars and people of this step. */
  let bodies: ReturnType<CallWorld["bodies"]> = [];

  const size = () => ({ long: world.spec().length / 2, wide: world.spec().width / 2 });
  const clear = (pose: CarPose) => clearOfBoxes(bodies, pose, MARGIN, size());

  /** True when the vehicle stands in nothing fixed at this pose. */
  function fits(pose: CarPose): boolean {
    const spec = world.spec();
    const { long, wide } = size();
    // The quick test answers for all but the tank, which may stand on what it rolls over.
    if (!clearOfWalls(grid(), pose, 0, { long, wide })) {
      const car = { x: pose.x, z: pose.z, heading: pose.heading, speed: 0, steerAngle: 0 };
      if (!spec.crushes || !hasRoom(grid(), car, spec)) return false;
    }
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
      return world.contains(x, z) && !inHouse(x, z);
    });
  }

  /** The lane that leads the straightest into lane `k`, the first of equal ones. */
  function straightest(k: number): number | undefined {
    const { heading } = poseOn(lanes[k] as Lane, 0);
    let [best, least]: [number | undefined, number] = [undefined, Infinity];
    for (const from of before[k] as number[]) {
      const lane = lanes[from] as Lane;
      const bend = turn(poseOn(lane, lane.length).heading, heading);
      if (bend < least) [best, least] = [from, bend];
    }
    return best;
  }

  /** The way of up to `metres` that ends at `s` on a lane, along the straightest lanes before it. */
  function wayTo(end: number, s: number, metres: number): Way {
    const points = [poseOn(lanes[end] as Lane, s) as Point];
    let [left, at] = [metres, s];
    for (let k: number | undefined = end; k !== undefined && left > 0; k = straightest(k)) {
      const lane = lanes[k] as Lane;
      for (let i = lane.xs.length - 1; i >= 0 && left > 0; i--) {
        const last = points.at(-1) as Point;
        const dx = (lane.xs[i] as number) - last.x;
        const dz = (lane.zs[i] as number) - last.z;
        const length = Math.hypot(dx, dz);
        if ((lane.along[i] as number) >= at || length === 0) continue;
        const share = Math.min(1, left / length);
        points.push({ x: last.x + dx * share, z: last.z + dz * share });
        left -= length * share;
      }
      at = Infinity;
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
  function* usable(way: Way, player: Point): Steps<boolean> {
    const start = poseOn(way, 0);
    const gap = Math.hypot(start.x - player.x, start.z - player.z);
    const free = () => !world.seen(start.x, start.z) && clear(start);
    if (gap < CALL.from || gap > CALL.to || !free()) return false;
    for (let s = 0; s < way.length; s += SAMPLE) {
      yield;
      if (!fits(poseOn(way, s))) return false;
    }
    // Steps may have passed since the first look.
    return free();
  }

  /** A way up a street that ends beside the player, or only its end when no way leads there. */
  function* route(player: Point): Steps<Way | CarPose | undefined> {
    let beside: CarPose | undefined;
    const reach = CALL.stopWithin + world.spec().length / 2 + 1;
    for (const { lane, s } of roads.near(player.x, player.z, reach)) {
      const { length } = lanes[lane] as Lane;
      for (const shift of SHIFTS) {
        yield;
        const at = Math.min(length, Math.max(0, s + shift));
        const stop = poseOn(lanes[lane] as Lane, at);
        const gap = distanceToCar(player, stop, world.spec());
        if (gap < CALL.stopGap || gap > CALL.stopWithin || !clear(stop)) continue;
        if (!standsFree(parking.world, stop, size())) continue;
        beside ??= stop;
        for (const metres of WAYS) {
          yield;
          const way = wayTo(lane, at, metres);
          if (yield* usable(way, player)) return way;
        }
      }
    }
    // Steps may have passed since the first look.
    return beside && clear(beside) ? beside : undefined;
  }

  /** The nearest free place that leaves the player some room; else the place where the car is. */
  function* freeSpot({ x, z }: Point, here: CarPose): Steps<Arrival> {
    const room = { x, z, heading: 0, speed: 0, halfWidth: 0, round: true } as const;
    const round = { ...room, halfLength: CALL.stopGap - MARGIN };
    const bodies = () => [...world.bodies(), round];
    return stand((yield* parking.search({ from: { x, z }, size: size(), bodies })) ?? here);
  }

  const stand = (pose: CarPose): Arrival => ({ pose, speed: 0, arrived: true });

  /** A way up the street, or else a place on the lane, or else a free place. */
  function* answerTo(player: Point, here: CarPose): Steps<Arrival> {
    const way = yield* route(player);
    if (way && "along" in way) {
      drive = { way, s: 0, speed: 0, steps: 0 };
      return { pose: poseOn(way, 0), speed: 0, arrived: false };
    }
    return way ? stand(way) : yield* freeSpot(player, here);
  }

  /** The part of the search for one picture; the answer once it is over. */
  function searchOn(): Arrival | undefined {
    if (!search) return undefined;
    bodies = world.bodies();
    const { done, value } = parking.goOn(search);
    if (done) search = undefined;
    return value;
  }

  return {
    /** True from the call until the car has arrived. */
    get coming(): boolean {
      return drive !== undefined || search !== undefined;
    },
    /** True while a place is searched for and the car stands. */
    get searching(): boolean {
      return search !== undefined;
    },
    /**
     * Where the car is now; undefined when `search` has to go on in the next pictures. `here` is where
     * it was: there it stays when the whole map is full.
     */
    call(player: Point, here: CarPose): Arrival | undefined {
      search = answerTo({ x: player.x, z: player.z }, here);
      return searchOn();
    },
    /** The next part of the search, once per picture: a slow picture has many steps. */
    search: searchOn,
    /** One fixed step of the drive; undefined while no car is on its way. */
    step(player: Point): Arrival | undefined {
      if (!drive) return undefined;
      const { way, s } = drive;
      const here = poseOn(way, s);
      const steps = drive.steps + 1;
      if (steps >= CALL.seconds / STEP) {
        // Too late: it stands still while `search` looks for a free place.
        drive = undefined;
        search = freeSpot({ x: player.x, z: player.z }, here);
        return { pose: here, speed: 0, arrived: false };
      }
      bodies = world.bodies();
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
      search = undefined;
    },
  };
}

export type CarCaller = ReturnType<typeof createCarCaller>;
