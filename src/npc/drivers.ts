// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: the driver of a car that was hit (A-68). Once the car stands they get out unhurt, walk
 * round it to the side of the kerb, look at the damage and complain. Later they get in again when
 * the car still drives, or wait beside it for the tow truck. They run from anything that comes
 * towards them, and nothing ever touches them (REQ-031). Pure state, without random numbers.
 */
import {
  boxContact,
  circleExits,
  circleOutOfBox,
  type Box,
  type Velocity,
} from "../cars/collision";
import type { Pose } from "./graph";

interface XZ {
  readonly x: number;
  readonly z: number;
}

/** A car off its lane, as its driver knows it. */
export interface DriverCar {
  readonly id: number;
  readonly box: Box;
  /** False while it slides, flies or drives. */
  readonly still: boolean;
  readonly drives: boolean;
  /** A tank rolls over it: they get out at once, wherever there is room. */
  readonly crushed?: boolean;
  /** Where it was hit along the car, from -1 (rear) to 1 (front). */
  readonly hitAt: number;
}

/** Inside, on the way to the kerb side, looking at the damage, on the way back, ready to drive. */
export type DriverStage = "in" | "out" | "look" | "back" | "ready";

export interface Driver extends Pose {
  readonly id: number;
  stage: DriverStage;
  /** The side of the door they use: 1 left, -1 right. */
  door: number;
  /** Seconds in this stage. */
  seconds: number;
  /** m/s; 0 while they stand. */
  pace: number;
  /** The phase of the step (rad). */
  phase: number;
  fleeing: boolean;
  /** Seconds without getting on, and the end of the car they go round after that: 1 front, -1 rear. */
  held: number;
  end: number | undefined;
  /** No way leads on: they stay where they are. */
  settled: boolean;
  /** How often they have complained, the seconds left of the bubble, and its line. */
  said: number;
  shouting: number;
  line: number;
}

export interface DriverWorld {
  /** Everything solid that stands or drives, with the velocity. */
  readonly boxes: readonly (Box & Velocity)[];
  /** True where nobody can stand: in a house. */
  readonly inside: (x: number, z: number) => boolean;
  /** The railings of bridges, which stop a walker (A-66). */
  readonly railings?: readonly Box[] | undefined;
}

/** What they say: short German lines as in REQ-031, at most 16 graphemes each. */
export const DRIVER_LINES = [
  "Mein Auto!",
  "So ein Mist!",
  "Na super!",
  "Mein Lack!",
  "Zefix!",
  "Des zahlst du!",
  "Frisch poliert!",
  "Augen auf, ey!",
  "Mir geht's gut!",
  "Wo schaust hin?",
  "Leasingwagen!",
  "Bro, mein Auto!",
] as const;

/** Radius (m) that stays free around a driver. */
export const DRIVER_RADIUS = 0.35;
/** The car stands so long (s) before they get out; they look so long before they get in again. */
export const GET_OUT_SECONDS = 1.2;
export const LOOK_SECONDS = 9;
/** They complain when they arrive and again after this time (s); a bubble stays for SAY_SECONDS. */
const SAY_AGAIN = 5;
const SAY_SECONDS = 2.5;
/** Walking and running pace (m/s) and how fast they turn (rad/s). */
const WALK = 1.5;
const RUN = 5;
const TURN = 9;
const STEP_RATE = 4.5;
/** They stand and walk this far (m) from the side of the car. */
const ROOM = 0.65;
/** A thing faster than this (m/s) is a danger for this long ahead (s) and this far aside (m). */
const FAST = 1.2;
const AHEAD = 1.3;
const ASIDE = 0.9;
/** They run this far (m) from the end of a car that is about to be hit. */
const SAFE = 2.5;
/** They are where they want to be within this distance (m). */
const THERE = 0.12;
/** Who gets on slower than this (m/s) for so long (s) tries the other end, and then gives up. */
const CREEP = 0.4;
const PATIENCE = 1;

/** A place in the frame of a box: metres to its left and ahead of its middle. */
interface Local {
  readonly side: number;
  readonly along: number;
}

function toLocal(box: Box, { x, z }: XZ): Local {
  const [sin, cos] = [Math.sin(box.heading), Math.cos(box.heading)];
  const [dx, dz] = [x - box.x, z - box.z];
  return { side: dx * cos - dz * sin, along: dx * sin + dz * cos };
}

function toWorld(box: Box, { side, along }: Local): XZ {
  const [sin, cos] = [Math.sin(box.heading), Math.cos(box.heading)];
  return { x: box.x + along * sin + side * cos, z: box.z + along * cos - side * sin };
}

/** The end of the car, 1 front or -1 rear, round which the way to `target` is shorter. */
function nearEnd({ halfLength }: Box, at: Local, target: Local): number {
  const long = halfLength + ROOM;
  const cost = (end: number) =>
    Math.abs(at.along - end * long) + Math.abs(target.along - end * long);
  return cost(1) <= cost(-1) ? 1 : -1;
}

/** True when a railing stands between two places, so that nobody gets from one to the other. */
function railBetween(from: XZ, to: XZ, railings: readonly Box[]): boolean {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const line: Box = {
    ...{ x: from.x + dx / 2, z: from.z + dz / 2, heading: Math.atan2(dx, dz) },
    ...{ halfLength: Math.hypot(dx, dz) / 2, halfWidth: 0 },
  };
  return railings.some((rail) => boxContact(line, rail) !== undefined);
}

/**
 * One step past the nearer end of the car that presses somebody against a railing. Undefined when
 * both ends are shut.
 */
function slipOut(at: XZ, car: Box, step: number, free: (to: XZ) => boolean): XZ | undefined {
  const way = circleExits(at.x, at.z, DRIVER_RADIUS, car).find(free);
  if (!way) return undefined;
  const share = Math.min(1, step / Math.hypot(way.x - at.x, way.z - at.z));
  return { x: at.x + (way.x - at.x) * share, z: at.z + (way.z - at.z) * share };
}

/** The next place on the way round the car to `target`, which is beside it. */
export function wayRound(
  box: Box,
  at: Local,
  target: Local,
  end = nearEnd(box, at, target),
): Local {
  const [wide, long] = [box.halfWidth + ROOM, box.halfLength + ROOM];
  const own = at.side < 0 ? -1 : 1;
  const beside = Math.abs(at.side) >= box.halfWidth + DRIVER_RADIUS;
  if (own * target.side > 0 && beside) return target;
  // Along the own side to the corner first, then across the end of the car.
  if (at.along * end < long - THERE) return { side: own * wide, along: end * long };
  return { side: Math.sign(target.side) * wide, along: end * long };
}

/** The line of the `count`-th complaint of driver `id`: another one each time. */
export function driverLine(id: number, count: number): number {
  return ((Math.imul(id, 0x9e3779b1) >>> 16) + 5 * count) % DRIVER_LINES.length;
}

/** The way (unit) out of the path of what comes nearest, or undefined when nothing does. */
function escape(driver: XZ, own: Box, boxes: DriverWorld["boxes"]): XZ | undefined {
  for (const box of boxes) {
    const vx = box.vx ?? box.speed * Math.sin(box.heading);
    const vz = box.vz ?? box.speed * Math.cos(box.heading);
    const speed = Math.hypot(vx, vz);
    if (speed < FAST) continue;
    const [ux, uz] = [vx / speed, vz / speed];
    const turn = box.heading - Math.atan2(vx, vz);
    const half =
      box.halfLength * Math.abs(Math.sin(turn)) + box.halfWidth * Math.abs(Math.cos(turn));
    const reach = box.halfLength + speed * AHEAD + 1;
    /** How far ahead of the box a place is, and how far to the left of its way. */
    const seen = ({ x, z }: XZ) => {
      const [dx, dz] = [x - box.x, z - box.z];
      return { ahead: dx * ux + dz * uz, left: dx * uz - dz * ux };
    };
    const me = seen(driver);
    const towards =
      me.ahead > -box.halfLength && me.ahead < reach && Math.abs(me.left) < half + ASIDE;
    if (towards) {
      const side = me.left < 0 ? -1 : 1;
      return { x: side * uz, z: -side * ux };
    }
    // It will hit the car beside them: away from the car, and then they wait there.
    const car = seen(own);
    const [awayX, awayZ] = [driver.x - own.x, driver.z - own.z];
    const away = Math.hypot(awayX, awayZ);
    if (car.ahead < 0 || car.ahead > reach + own.halfLength) continue;
    if (Math.abs(car.left) > half + own.halfWidth) continue;
    return away < own.halfLength + SAFE ? { x: awayX / away, z: awayZ / away } : { x: 0, z: 0 };
  }
  return undefined;
}

export function createDrivers() {
  const drivers = new Map<number, Driver>();

  function enter(driver: Driver, stage: DriverStage) {
    driver.stage = stage;
    driver.seconds = 0;
  }

  /** They start to look for a way again. */
  function seek(driver: Driver, stage: DriverStage) {
    enter(driver, stage);
    Object.assign(driver, { held: 0, end: undefined, settled: false });
  }

  /** Somebody who does not get on tries the way round the other end, and then stays. */
  function hold(driver: Driver, near: number) {
    if (driver.end === undefined) driver.end = -near;
    else Object.assign(driver, { settled: true, pace: 0 });
    driver.held = 0;
  }

  /** Moves towards `to` unless a house is there; true when they arrived. */
  function walk(driver: Driver, to: XZ, pace: number, dt: number, inside: DriverWorld["inside"]) {
    const [dx, dz] = [to.x - driver.x, to.z - driver.z];
    const left = Math.hypot(dx, dz);
    const step = Math.min(left, pace * dt);
    const share = step / Math.max(left, 1e-9);
    const next = { x: driver.x + dx * share, z: driver.z + dz * share };
    const free = !inside(next.x, next.z);
    driver.pace = free && left > THERE ? pace : 0;
    if (free) Object.assign(driver, next);
    if (left > THERE) face(driver, Math.atan2(dx, dz), dt);
    driver.phase += driver.pace * STEP_RATE * dt;
    return left <= THERE;
  }

  function face(driver: Driver, heading: number, dt: number) {
    const turn = Math.atan2(Math.sin(heading - driver.heading), Math.cos(heading - driver.heading));
    driver.heading += Math.sign(turn) * Math.min(Math.abs(turn), TURN * dt);
  }

  const doorOf = (box: Box, side: number) =>
    toWorld(box, { side: side * (box.halfWidth + ROOM), along: 0.1 });

  /**
   * The door that opens: the left one, else the right one, else none. A tank presses the driver out
   * in any case. Nobody gets out over the railing of a bridge, however near the car stands to it.
   */
  function openDoor(
    { box, crushed }: DriverCar,
    { boxes, inside, railings = [] }: DriverWorld,
  ): number | undefined {
    const solid = [...boxes, ...railings];
    const sides = [1, -1].filter((side) => !railBetween(box, doorOf(box, side), railings));
    const open = sides.find((side) => {
      const { x, z } = doorOf(box, side);
      return !inside(x, z) && !solid.some((other) => circleOutOfBox(x, z, DRIVER_RADIUS, other));
    });
    return open ?? (crushed ? (sides[0] ?? 1) : undefined);
  }

  function say(driver: Driver) {
    driver.said += 1;
    driver.line = driverLine(driver.id, driver.said);
    driver.shouting = SAY_SECONDS;
  }

  /** One step of somebody outside; true when they complain in it. */
  function outside(driver: Driver, car: DriverCar, dt: number, world: DriverWorld): boolean {
    const { box } = car;
    const said = driver.said;
    driver.shouting = Math.max(0, driver.shouting - dt);
    const run = escape(driver, box, world.boxes);
    const from = { x: driver.x, z: driver.z };
    let near: number | undefined;
    driver.fleeing = run !== undefined;
    if (run) {
      const to = { x: driver.x + run.x, z: driver.z + run.z };
      if (driver.shouting === 0) say(driver);
      walk(driver, to, RUN, dt, world.inside);
      seek(driver, "out");
    } else {
      const place =
        driver.stage === "back"
          ? { side: driver.door * (box.halfWidth + ROOM), along: 0.1 }
          : { side: -(box.halfWidth + ROOM), along: car.hitAt * (box.halfLength - 0.4) };
      if (!car.still) driver.settled = false;
      const at = toLocal(box, driver);
      const next = wayRound(box, at, place, driver.end);
      const there =
        driver.settled ||
        (walk(driver, toWorld(box, next), WALK, dt, world.inside) && next === place);
      if (!there) near = nearEnd(box, at, place);
      if (driver.stage === "look") {
        face(driver, Math.atan2(box.x - driver.x, box.z - driver.z), dt);
        if (driver.said === 1 && driver.seconds >= SAY_AGAIN) say(driver);
        if (!there) seek(driver, "out");
        else if (car.drives && car.still && driver.seconds >= LOOK_SECONDS) seek(driver, "back");
      } else if (there && driver.stage === "out") {
        enter(driver, "look");
        if (driver.shouting === 0) say(driver);
      } else if (there) enter(driver, car.drives && car.still ? "ready" : "look");
    }
    // Nothing touches them, however close it comes, and a railing stops them.
    const { railings = [] } = world;
    for (let pass = 0; pass < 3; pass++) {
      for (const other of [...world.boxes, ...railings]) {
        const out = circleOutOfBox(driver.x, driver.z, DRIVER_RADIUS, other);
        if (out) Object.assign(driver, out);
      }
    }
    // Between the car and a railing there may be no room for them: they do not go over the railing.
    if (railBetween(from, driver, railings)) {
      const free = (to: XZ) => !world.inside(to.x, to.z) && !railBetween(from, to, railings);
      Object.assign(driver, slipOut(from, box, RUN * dt, free) ?? from);
    }
    const creeps = Math.hypot(driver.x - from.x, driver.z - from.z) < CREEP * dt;
    driver.held = near !== undefined && creeps ? driver.held + dt : 0;
    if (near !== undefined && driver.held >= PATIENCE) hold(driver, near);
    return driver.said > said;
  }

  const outOfCar = ({ stage }: Driver) => stage !== "in" && stage !== "ready";

  return {
    /** The drivers who are out of their cars, to draw. */
    get out(): readonly Driver[] {
      return [...drivers.values()].filter(outOfCar);
    },
    /** True when the driver is back in the car and it may drive on. */
    ready: (id: number): boolean => drivers.get(id)?.stage === "ready",
    /** Steps the drivers of these cars, and forgets those of the others. Returns who complains. */
    step(dt: number, cars: readonly DriverCar[], world: DriverWorld): Driver[] {
      const loud: Driver[] = [];
      for (const id of drivers.keys()) if (!cars.some((car) => car.id === id)) drivers.delete(id);
      for (const car of cars) {
        let driver = drivers.get(car.id);
        if (!driver) {
          const { x, z, heading } = car.box;
          driver = {
            ...{ id: car.id, x, z, heading, stage: "in", door: 1, seconds: 0, pace: 0, phase: 0 },
            ...{ fleeing: false, said: 0, shouting: 0, line: 0 },
            ...{ held: 0, end: undefined, settled: false },
          };
          drivers.set(car.id, driver);
        }
        driver.seconds += dt;
        if (outOfCar(driver)) {
          if (outside(driver, car, dt, world)) loud.push(driver);
          continue;
        }
        if (driver.stage === "ready") continue;
        if (!car.still) driver.seconds = 0;
        if (driver.seconds < GET_OUT_SECONDS && !car.crushed) continue;
        const door = openDoor(car, world);
        if (door === undefined) {
          // Nobody can get out: they drive on when they can.
          if (car.drives && driver.seconds >= LOOK_SECONDS) enter(driver, "ready");
          continue;
        }
        const place = doorOf(car.box, door);
        if (!car.crushed && escape(place, car.box, world.boxes)) continue;
        Object.assign(driver, { door, ...place, heading: car.box.heading + (door * Math.PI) / 2 });
        seek(driver, "out");
      }
      return loud;
    },
    /** The car was hit again or stays where it is: its driver gets out again. */
    getOut(id: number) {
      const driver = drivers.get(id);
      if (driver?.stage === "ready") enter(driver, "in");
    },
  };
}
