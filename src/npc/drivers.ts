// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068, REQ-088: the driver of a car that was hit (A-68, A-88). Once the car stands they get out
 * unhurt. If it was the player, they yell at them first. Then they walk round the car to the side of
 * the kerb and look at the damage. Later they get in again when the car still drives, or wait beside
 * it for the tow truck. They run from anything that comes towards them, and nothing ever touches them
 * (REQ-031). Pure state, without random numbers.
 */
import { bus } from "../car/busSpec";
import {
  boxContact,
  circleExits,
  circleOutOfBox,
  type Box,
  type Velocity,
} from "../cars/collision";
import type { Pose } from "./graph";
import type { Who } from "./share";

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
  /** The crash with the player's vehicle; undefined when only other cars hit this one. */
  readonly crash?: CrashMemory | undefined;
  /** REQ-098: the player takes this car. The driver gets out at once and never gets in again. */
  readonly taken?: true;
}

/**
 * REQ-088: a crash with the player's vehicle, and what its driver has done already. Each happens at
 * most once in a crash. The driver sets `yelled` and `looked`, aftermath.ts the rest.
 */
export interface CrashMemory {
  /** REQ-104: the player who drove, or who takes the car. */
  readonly who: Who;
  /** The player drove into the rear end. */
  readonly rear: boolean;
  /** The driver knows the player from an earlier crash. */
  readonly again: boolean;
  yelled: boolean;
  looked: boolean;
  smoked: boolean;
}

/**
 * Inside, yelling at the player, on the way to the kerb side, looking at the damage, smoking there, on
 * the way back, ready to drive.
 */
export type DriverStage = "in" | "yell" | "out" | "look" | "smoke" | "back" | "ready";

/** Where they get out: at a door or, when both are blocked, at an end of the car. */
export type Exit = "left" | "right" | "rear" | "front";

export interface Driver extends Pose {
  readonly id: number;
  stage: DriverStage;
  exit: Exit;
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
  /**
   * How often they have complained, the seconds since then, the seconds left of the bubble and of the
   * wave of the arm, and the line (its place in DRIVER_LINES).
   */
  said: number;
  silent: number;
  shouting: number;
  waving: number;
  line: number;
  /** How far the right arm is raised and its elbow is folded (rad) while they smoke. */
  raise: number;
  fold: number;
}

/** REQ-088: a driver begins to say something. */
export interface DriverCue {
  /** They yell at the player, look at the damage, or complain in any other case. */
  readonly kind: "yell" | "look" | "aside";
  readonly driver: Driver;
  readonly rear: boolean;
  readonly again: boolean;
  /** REQ-104: the player whom it is about; undefined when no player had a part in it. */
  readonly who: Who | undefined;
}

export interface DriverWorld {
  /** Everything solid that stands or drives, with the velocity. */
  readonly boxes: readonly (Box & Velocity)[];
  /** True where nobody can stand: in a house. */
  readonly inside: (x: number, z: number) => boolean;
  /** The railings of bridges, which stop a walker (A-66). */
  readonly railings?: readonly Box[] | undefined;
  /**
   * The walker or the vehicle of this player, or of the nearest one to a place. Without it nobody yells
   * at them.
   */
  readonly playerFor?: ((who: Who | undefined, at: Pose) => XZ | undefined) | undefined;
}

/**
 * What they say: short German lines as in REQ-031, at most 16 graphemes each. The code asks for a line
 * by its ID, so the words can come from the texts of the game later.
 */
const WORDS = {
  "driver.car": "Mein Auto!",
  "driver.mess": "So ein Mist!",
  "driver.great": "Na super!",
  "driver.paint": "Mein Lack!",
  "driver.darn": "Zefix!",
  "driver.pay": "Des zahlst du!",
  "driver.polished": "Frisch poliert!",
  "driver.eyes": "Augen auf, ey!",
  "driver.fine": "Mir geht's gut!",
  "driver.where": "Wo schaust hin?",
  "driver.lease": "Leasingwagen!",
  "driver.bro": "Bro, mein Auto!",
} as const;
export type DriverLineId = keyof typeof WORDS;
export type DriverLine = (typeof WORDS)[DriverLineId];
export const driverWords = (id: DriverLineId): DriverLine => WORDS[id];
/** All IDs and their words, in the order of the rows of the speech bubbles. */
export const DRIVER_LINE_IDS = Object.keys(WORDS) as DriverLineId[];
export const DRIVER_LINES: readonly DriverLine[] = DRIVER_LINE_IDS.map(driverWords);
/** REQ-098: what the driver of a taken car says; the other lines are about a crash. */
const TAKEN_LINES = (["driver.car", "driver.bro", "driver.lease", "driver.darn"] as const).map(
  (id) => DRIVER_LINE_IDS.indexOf(id),
);

/** Radius (m) that stays free around a driver. */
export const DRIVER_RADIUS = 0.35;
/** The car stands so long (s) before they get out; they look so long before they get in again. */
export const GET_OUT_SECONDS = 1.2;
/** REQ-098: ... and so long when the player opens the door. */
export const TAKEN_SECONDS = 0.5;
export const LOOK_SECONDS = 9;
/** REQ-088: they yell for so long (s) at a player who is at most this far (m) away. */
export const YELL_SECONDS = 4;
export const YELL_RANGE = 40;
/** They smoke for so long (s), and at a car that cannot drive until the cigarette is gone. */
export const SMOKE_SECONDS = 14;
export const SMOKE_END = 40;
/** Who runs from a car or cannot get out complains at most every so many seconds. */
export const ASIDE_EVERY = 6;
/** The bubble of a line stays for so long (s), that of a yell for YELL_SECONDS. */
const SAY_SECONDS = 2.5;
/** Walking and running pace (m/s) and how fast they turn (rad/s). */
const WALK = 1.5;
const RUN = 5;
const TURN = 9;
const STEP_RATE = 4.5;
/** They stand and walk this far (m) from the side of the car. */
const ROOM = 0.65;
/** REQ-098: whose car is gone waits this far (m) from where its side was: the lane is free there. */
const KERB = 1.3;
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

/** The places to get out, the best one first, and how far they turn from the way of the car (rad). */
const EXITS: readonly Exit[] = ["left", "right", "rear", "front"];
/** REQ-103: a bus has its front door on the right, so far (m) behind its front (busSpec.ts). */
const BUS_EXITS: readonly Exit[] = ["right", "left", "rear", "front"];
const isBus = ({ halfLength }: Pick<Box, "halfLength">) => halfLength > 4;
const BUS_DOOR = bus.length / 2 - bus.exit.along;
/** The door of the larger vans is so far (m) behind their front; that of a car is at its middle. */
const VAN_DOOR = 1.75;
const doorOf = (box: Box) => {
  if (isBus(box)) return box.halfLength - BUS_DOOR;
  return box.halfLength > 2.5 ? box.halfLength - VAN_DOOR : 0.1;
};
const TURNS: Readonly<Record<Exit, number>> = {
  ...{ left: Math.PI / 2, right: -Math.PI / 2, rear: Math.PI, front: 0 },
};
function exitPlace(box: Box, exit: Exit): Local {
  const { halfWidth, halfLength } = box;
  const [wide, long] = [halfWidth + ROOM, halfLength + ROOM];
  if (exit === "rear" || exit === "front")
    return { side: 0, along: exit === "rear" ? -long : long };
  return { side: exit === "left" ? wide : -wide, along: doorOf(box) };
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

/** The next place on the way round the car to `target`, which is beside it or at one of its ends. */
export function wayRound(
  box: Box,
  at: Local,
  target: Local,
  end = nearEnd(box, at, target),
): Local {
  const [wide, long] = [box.halfWidth + ROOM, box.halfLength + ROOM];
  const own = at.side < 0 ? -1 : 1;
  const beside = Math.abs(at.side) >= box.halfWidth + DRIVER_RADIUS;
  if (target.side === 0) {
    const goal = Math.sign(target.along);
    if (at.along * goal >= box.halfLength + DRIVER_RADIUS) return target;
    // Along the side to that end; from the other end to the corner first.
    return { side: own * wide, along: (beside ? goal : -goal) * long };
  }
  if (own * target.side > 0 && beside) return target;
  // Along the own side to the corner first, then across the end of the car.
  if (at.along * end < long - THERE) return { side: own * wide, along: end * long };
  return { side: Math.sign(target.side) * wide, along: end * long };
}

/** The line of the `count`-th complaint of driver `id`: another one each time. */
export function driverLine(id: number, count: number, taken = false): number {
  const pick = (Math.imul(id, 0x9e3779b1) >>> 16) + 5 * count;
  return taken ? (TAKEN_LINES[pick % TAKEN_LINES.length] as number) : pick % DRIVER_LINES.length;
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

const isNear = (a: XZ, b: XZ | undefined) =>
  b !== undefined && Math.hypot(a.x - b.x, a.z - b.z) <= YELL_RANGE;
const outOfCar = ({ stage }: Driver) => stage !== "in" && stage !== "ready";

export function createDrivers() {
  const drivers = new Map<number, Driver>();
  /** Who has begun to say something in this step. */
  let cues: DriverCue[] = [];

  /** Begins a stage. The arm of a smoker goes down with the end of the scene, whoever ends it. */
  function enter(driver: Driver, stage: DriverStage) {
    Object.assign(driver, { stage, seconds: 0, raise: 0, fold: 0 });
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

  const placeAt = (box: Box, exit: Exit) => toWorld(box, exitPlace(box, exit));

  /**
   * Where they get out: the first of EXITS with room, else nowhere. A tank presses the driver out in
   * any case. Nobody gets out over the railing of a bridge, however near the car stands to it.
   */
  function openExit(
    { box, crushed }: DriverCar,
    { boxes, inside, railings = [] }: DriverWorld,
  ): Exit | undefined {
    const solid = [...boxes, ...railings];
    const exits = (isBus(box) ? BUS_EXITS : EXITS).filter(
      (exit) => !railBetween(box, placeAt(box, exit), railings),
    );
    const open = exits.find((exit) => {
      const { x, z } = placeAt(box, exit);
      return !inside(x, z) && !solid.some((other) => circleOutOfBox(x, z, DRIVER_RADIUS, other));
    });
    return open ?? (crushed ? (exits[0] ?? "left") : undefined);
  }

  function say(driver: Driver, kind: DriverCue["kind"], { crash, taken }: DriverCar) {
    const said = driver.said + 1;
    const seconds = kind === "yell" ? YELL_SECONDS : SAY_SECONDS;
    const line = driverLine(driver.id, said, taken);
    Object.assign(driver, { said, line, silent: 0, shouting: seconds, waving: seconds });
    cues.push({
      kind,
      driver,
      rear: crash?.rear ?? false,
      again: crash?.again ?? false,
      who: crash?.who,
    });
  }

  /** REQ-088: they yell once in a crash. If the player is too far away then, they leave it out. */
  function yell(driver: Driver, car: DriverCar, { playerFor }: DriverWorld) {
    const { crash } = car;
    if (!crash || crash.yelled) return;
    crash.yelled = true;
    if (!isNear(driver, playerFor?.(crash.who, driver))) return;
    seek(driver, "yell");
    driver.pace = 0;
    say(driver, "yell", car);
  }

  /** They are at the damage. They speak of it once in a crash. */
  function arrive(driver: Driver, car: DriverCar) {
    const { crash } = car;
    enter(driver, "look");
    if (crash ? crash.looked : driver.said > 0) return;
    if (crash) crash.looked = true;
    say(driver, crash ? "look" : "aside", car);
  }

  /** One step of somebody who stands: they yell at the player, or smoke. */
  function stand(driver: Driver, { box, still, drives }: DriverCar, dt: number, player?: XZ) {
    const { stage, seconds } = driver;
    const at = stage === "yell" ? (player ?? box) : box;
    face(driver, Math.atan2(at.x - driver.x, at.z - driver.z), dt);
    if (stage === "yell") {
      if (seconds >= YELL_SECONDS) seek(driver, "out");
    } else if (!still) seek(driver, "out");
    else if (drives && seconds >= SMOKE_SECONDS) seek(driver, "back");
    else if (seconds >= SMOKE_END) enter(driver, "look");
  }

  /** One step of somebody outside. */
  function outside(driver: Driver, car: DriverCar, dt: number, world: DriverWorld) {
    const { box } = car;
    const run = escape(driver, box, world.boxes);
    if (!run) yell(driver, car, world);
    const from = { x: driver.x, z: driver.z };
    let near: number | undefined;
    driver.fleeing = run !== undefined;
    if (run) {
      const to = { x: driver.x + run.x, z: driver.z + run.z };
      if (driver.silent >= ASIDE_EVERY) say(driver, "aside", car);
      walk(driver, to, RUN, dt, world.inside);
      // What they did is over: they yell and smoke only once.
      seek(driver, "out");
    } else if (driver.stage === "yell" || driver.stage === "smoke") {
      stand(driver, car, dt, world.playerFor?.(car.crash?.who, driver));
    } else {
      const place =
        driver.stage === "back"
          ? exitPlace(box, driver.exit)
          : {
              side: -(box.halfWidth + (car.taken ? KERB : ROOM)),
              along: car.hitAt * (box.halfLength - 0.4),
            };
      if (!car.still) driver.settled = false;
      const at = toLocal(box, driver);
      const next = wayRound(box, at, place, driver.end);
      const there =
        driver.settled ||
        (walk(driver, toWorld(box, next), WALK, dt, world.inside) && next === place);
      if (!there) near = nearEnd(box, at, place);
      if (driver.stage === "look") {
        // Their car is with the player, wherever that is.
        const at = car.taken ? (world.playerFor?.(car.crash?.who, driver) ?? box) : box;
        face(driver, Math.atan2(at.x - driver.x, at.z - driver.z), dt);
        if (!there) seek(driver, "out");
        else if (car.drives && car.still && driver.seconds >= LOOK_SECONDS) seek(driver, "back");
      } else if (there && driver.stage === "out") arrive(driver, car);
      else if (there) enter(driver, car.drives && car.still ? "ready" : "look");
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
  }

  function sitDown({ id, box: { x, z, heading } }: DriverCar): Driver {
    const driver: Driver = {
      ...{ id, x, z, heading, stage: "in", exit: "left", seconds: 0, pace: 0, phase: 0 },
      ...{ fleeing: false, said: 0, silent: Infinity, shouting: 0, waving: 0, line: 0 },
      ...{ held: 0, end: undefined, settled: false, raise: 0, fold: 0 },
    };
    drivers.set(id, driver);
    return driver;
  }

  /** One step of somebody in the car: they get out once it stands and there is room. */
  function insideCar(driver: Driver, car: DriverCar, world: DriverWorld) {
    const { box, crash, crushed, drives } = car;
    Object.assign(driver, { x: box.x, z: box.z });
    if (driver.stage === "ready") return;
    if (!car.still) driver.seconds = 0;
    if (driver.seconds < (car.taken ? TAKEN_SECONDS : GET_OUT_SECONDS) && !crushed) return;
    const exit = openExit(car, world);
    if (exit === undefined) {
      // Nobody can get out: they call from inside, and drive on when they can.
      if (drives && driver.seconds >= LOOK_SECONDS) enter(driver, "ready");
      else if (crash && driver.silent >= ASIDE_EVERY) {
        if (isNear(driver, world.playerFor?.(crash.who, driver))) say(driver, "aside", car);
      }
      return;
    }
    const place = placeAt(box, exit);
    if (!crushed && escape(place, box, world.boxes)) return;
    Object.assign(driver, { exit, ...place, heading: box.heading + TURNS[exit] });
    seek(driver, "out");
    yell(driver, car, world);
  }

  return {
    /** The drivers who are out of their cars, to draw. */
    get out(): readonly Driver[] {
      return [...drivers.values()].filter(outOfCar);
    },
    /** The driver of this car, wherever they are. */
    of: (id: number): Driver | undefined => drivers.get(id),
    /** True when the driver stands or walks outside. */
    isOut(id: number): boolean {
      const driver = drivers.get(id);
      return driver !== undefined && outOfCar(driver);
    },
    /** True when the driver is back in the car and it may drive on. */
    ready: (id: number): boolean => drivers.get(id)?.stage === "ready",
    /**
     * REQ-088: true while a driver has something to do with a player near them: until they have looked
     * at the damage, and for the time of the cigarette. So long nobody tows the car away.
     */
    busy(
      id: number,
      playerFor: NonNullable<DriverWorld["playerFor"]>,
      crash: CrashMemory | undefined,
    ): boolean {
      const driver = drivers.get(id);
      if (!driver || !crash || !isNear(driver, playerFor(crash.who, driver))) return false;
      const { stage, seconds } = driver;
      if (stage === "in" || stage === "look") return seconds < LOOK_SECONDS;
      if (stage === "smoke") return seconds < SMOKE_SECONDS;
      return stage === "yell" || (stage === "out" && !crash.looked);
    },
    /**
     * REQ-088: somebody who looks at the damage begins to smoke there. Returns them, so that the scene
     * can move their arm (`raise`, `fold`); undefined when they do something else.
     */
    smoke(id: number): Driver | undefined {
      const driver = drivers.get(id);
      if (driver?.stage !== "look") return undefined;
      enter(driver, "smoke");
      // The line of the scene comes in place of the one at the damage.
      return Object.assign(driver, { pace: 0, shouting: 0, waving: 0 });
    },
    /** Steps the drivers of these cars, and forgets those of the others. Returns who speaks. */
    step(dt: number, cars: readonly DriverCar[], world: DriverWorld): readonly DriverCue[] {
      cues = [];
      for (const id of drivers.keys()) if (!cars.some((car) => car.id === id)) drivers.delete(id);
      for (const car of cars) {
        const driver = drivers.get(car.id) ?? sitDown(car);
        driver.seconds += dt;
        driver.silent += dt;
        driver.shouting = Math.max(0, driver.shouting - dt);
        driver.waving = Math.max(0, driver.waving - dt);
        if (outOfCar(driver)) outside(driver, car, dt, world);
        else insideCar(driver, car, world);
      }
      return cues;
    },
    /** REQ-098: somebody goes from one list of drivers to another, as they are. */
    release(id: number): Driver | undefined {
      const driver = drivers.get(id);
      drivers.delete(id);
      return driver;
    },
    adopt(driver: Driver) {
      drivers.set(driver.id, driver);
      if (outOfCar(driver)) seek(driver, "out");
      else enter(driver, "in");
    },
    /** The car was hit again or stays where it is: its driver gets out again. */
    getOut(id: number) {
      const driver = drivers.get(id);
      if (driver?.stage === "ready") enter(driver, "in");
    },
  };
}
