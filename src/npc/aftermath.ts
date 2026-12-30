// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: what happens after a crash of a traffic car: its damage (crashDamage.ts), its driver
 * (drivers.ts) and its way back into the traffic (driveOn.ts). A car that cannot drive, or finds no
 * way, waits for the tow truck: it goes once nobody looks (REQ-026). REQ-088: it also remembers each
 * crash with the player, for what the driver says. Pure state.
 */
import { boxContact, circleOutOfBox, type Box, type Velocity } from "../cars/collision";
import { drives, hurt, newDamage, type CarDamage } from "../cars/crashDamage";
import { startDriveOn, stepDriveOn, type DriveOn } from "./driveOn";
import {
  DRIVER_RADIUS,
  createDrivers,
  type CrashMemory,
  type Driver,
  type DriverCar,
  type DriverCue,
  type DriverWorld,
} from "./drivers";
import { bodyBox, bodyHeading, toBodyFrame, type Body, type FlightWorld } from "../cars/flight";
import type { Pose, RoadGraph } from "./graph";
import { isFlat, type Wreck, type WreckEvent } from "../cars/pileup";
import { awayFrom, nearestOf, type Who } from "./share";
import { sameCrash } from "./street/startRules";

/** At most so many damaged cars drive in the traffic: each one is a draw call of its own. */
export const MAX_BATTERED = 4;
/** A car that drives on keeps this far (m) from everything. */
const GAP = 0.3;

/** REQ-088: from this closing speed (m/s) a contact with the player's vehicle is a crash. */
export const INCIDENT_SPEED = 5 / 3.6;
/** The rear of a car: from its end (-1) to here. */
const REAR = -0.6;

/**
 * REQ-088: true when the player, who moves at (vx, vz), drove into the rear of a car: at most 45
 * degrees from its way.
 */
export function fromBehind(heading: number, { vx, vz }: Motion, hitAt: number): boolean {
  const along = vx * Math.sin(heading) + vz * Math.cos(heading);
  return hitAt <= REAR && along > 0 && along >= Math.hypot(vx, vz) * Math.SQRT1_2;
}
interface Motion {
  readonly vx: number;
  readonly vz: number;
}

/** REQ-088: a car that stands on its lane while its driver is out. `hitAt`: see DriverCar. */
export type Standing = Pick<DriverCar, "id" | "box" | "hitAt">;

/** A car that is back on its lane. */
export interface Joined {
  readonly wreck: Wreck;
  readonly lane: number;
  readonly s: number;
  readonly shift: number;
  readonly speed: number;
}

/** What is around the cars: everything solid but the wrecks, and people as circles. */
export interface Around {
  readonly boxes: readonly (Box & Velocity)[];
  readonly people: readonly { readonly x: number; readonly z: number; readonly radius: number }[];
  /** The railings of bridges, for the drivers on foot: a car knows them from `wall`. */
  readonly railings?: readonly Box[] | undefined;
  /** The players, at whom the drivers yell (REQ-088). */
  readonly players?: readonly PlayerPlace[] | undefined;
}

/** REQ-104: where a player is. */
export interface PlayerPlace {
  readonly who: Who;
  readonly x: number;
  readonly z: number;
}

/** A crash with a player, and when (s) the last contact was. */
interface Crash extends CrashMemory {
  last: number;
}

interface CrashRecord {
  readonly damage: CarDamage;
  /** Where the last hit was along the car, from -1 to 1. */
  hitAt: number;
  drive?: DriveOn | undefined;
  /** It found no way: it waits for the tow truck. */
  stranded: boolean;
}

export function createAftermath(
  graph: RoadGraph,
  world: FlightWorld,
  inside: (x: number, z: number) => boolean,
  onCue: (cue: DriverCue, taken: boolean) => void,
) {
  const records = new Map<number, CrashRecord>();
  /** Apart from the damage: a car that is whole again for the picture still knows the player. */
  const crashes = new Map<number, Crash[]>();
  const drivers = createDrivers();
  /** REQ-098: those whose car the player takes, and the cars as they stood. */
  const robbed = createDrivers();
  const taken = new Map<number, DriverCar>();
  let time = 0;
  /** The damaged cars that drive in the traffic again. */
  const battered = new Map<number, Wreck>();

  function recordOf(id: number): CrashRecord {
    const record = records.get(id) ?? { damage: newDamage(), hitAt: 0, stranded: false };
    records.set(id, record);
    return record;
  }

  /** The last crash of this car, whoever drove. Each player has one at most, the last one comes last. */
  const crashOf = (id: number): Crash | undefined => crashes.get(id)?.at(-1);
  const crashWith = (id: number, who: Who) =>
    crashes.get(id)?.find((crash) => crash.who.id === who.id);

  /** The place of the player who crashed into a car or takes it; without one the nearest player. */
  const playerFor = (players: readonly PlayerPlace[]) => (who: Who | undefined, at: Pose) =>
    players.find((one) => one.who.id === who?.id) ?? nearestOf(players, at);

  /** The crash that a contact of this player now belongs to. */
  function lasting(id: number, who: Who): Crash | undefined {
    const crash = crashWith(id, who);
    return crash && sameCrash(time - crash.last, drivers.isOut(id)) ? crash : undefined;
  }

  function place(body: Body, { x, z, heading }: Pose, speed: number) {
    Object.assign(body, {
      ...{ x, z, y: world.groundAt(x, z) + body.halfHeight },
      ...{ qx: 0, qy: Math.sin(heading / 2), qz: 0, qw: Math.cos(heading / 2) },
      ...{ vx: speed * Math.sin(heading), vz: speed * Math.cos(heading) },
    });
  }

  /** One step of a car on its way to its lane; the place on the lane once it is there. */
  function steer(
    wreck: Wreck,
    record: CrashRecord,
    drive: DriveOn,
    dt: number,
    { boxes, people }: Around,
  ) {
    const { body } = wreck;
    const box = bodyBox(body);
    const pose = { x: body.x, z: body.z, heading: bodyHeading(body) };
    const blocked = (from: Pose, to: Pose) => {
      const size = { halfLength: box.halfLength + GAP, halfWidth: box.halfWidth + GAP };
      const next = { ...to, ...size };
      const nearer = (other: Box) => {
        const depth = boxContact(next, other)?.depth ?? 0;
        return depth > (boxContact({ ...from, ...size }, other)?.depth ?? 0);
      };
      return (
        boxes.some(nearer) ||
        people.some(({ x, z, radius }) => circleOutOfBox(x, z, radius, next)) ||
        world.wall?.(from, { ...box, ...to }) !== undefined
      );
    };
    const step = stepDriveOn(graph, drive, pose, dt, blocked);
    place(body, step.pose, step.state === "driving" ? drive.speed : 0);
    if (step.state === "failed") {
      record.drive = undefined;
      record.stranded = true;
      drivers.getOut(wreck.id);
    }
    return step.state === "joined" ? step : undefined;
  }

  return {
    /** The drivers who stand and walk outside. */
    get drivers(): readonly Driver[] {
      return taken.size > 0 ? [...drivers.out, ...robbed.out] : drivers.out;
    },
    driverOf: (id: number): Driver | undefined => drivers.of(id) ?? robbed.of(id),
    /** True while the driver of this car is outside. */
    isOut: (id: number): boolean => drivers.isOut(id) || robbed.isOut(id),
    /** REQ-098: the player takes this car, or has taken it. */
    isTaken: (id: number): boolean => taken.has(id),
    /** REQ-098: where the cars stood whose drivers have to get out for the player. */
    get taken(): readonly Box[] {
      return [...taken.values()].map(({ box }) => box);
    },
    /**
     * REQ-098: a player takes the car that stands here. Its driver gets out, or leaves the damage
     * that they look at, and complains. False while another player takes it (REQ-104).
     */
    rob(id: number, box: Box, who: Who): boolean {
      const earlier = taken.get(id);
      if (earlier) return earlier.crash?.who.id === who.id;
      const done = { yelled: false, looked: false, smoked: false };
      const crash = { who, rear: false, again: false, ...done };
      taken.set(id, { id, box, still: true, drives: false, hitAt: 0, crash, taken: true });
      const driver = drivers.release(id);
      if (driver) robbed.adopt(driver);
      return true;
    },
    /**
     * REQ-098: the player has gone before the car was theirs. Its driver is one as before. False when
     * another player takes it (REQ-104).
     */
    letGo(id: number, who: Who): boolean {
      const car = taken.get(id);
      if (car && car.crash?.who.id !== who.id) return false;
      taken.delete(id);
      const driver = robbed.release(id);
      if (driver) drivers.adopt(driver);
      return true;
    },
    /** REQ-098: takes the drivers without a car away for whom this is true. */
    forgetTaken(gone: (driver: Driver) => boolean) {
      for (const id of taken.keys()) {
        const driver = robbed.of(id);
        if (driver && robbed.isOut(id) && gone(driver)) taken.delete(id);
      }
    },
    /** True once they are back in the car and it may drive on. */
    ready: drivers.ready,
    /** REQ-088: true while the driver has something to do with the player who crashed into the car. */
    busy: (id: number, players: readonly PlayerPlace[]): boolean =>
      drivers.busy(id, playerFor(players), crashOf(id)),
    /** REQ-088: the last crash of this car with a player. */
    crashOf: crashOf as (id: number) => CrashMemory | undefined,
    /** REQ-088: this player crashed into this car, maybe from behind. */
    crash(id: number, rear: boolean, who: Who) {
      const same = lasting(id, who);
      if (same) same.last = time;
      else {
        const done = { yelled: false, looked: false, smoked: false };
        const again = crashWith(id, who) !== undefined;
        const others = (crashes.get(id) ?? []).filter((crash) => crash.who.id !== who.id);
        crashes.set(id, [...others, { who, rear, again, ...done, last: time }]);
      }
    },
    /** REQ-088: this player touches the car: the crash goes on, but this is none of its own. */
    touch(id: number, who: Who) {
      const same = lasting(id, who);
      if (same) same.last = time;
    },
    /**
     * REQ-088: the driver who looks at the damage begins to smoke, once in a crash with the player.
     * Returns them for the scene; undefined when they do not.
     */
    smoke(id: number): Driver | undefined {
      const crash = crashOf(id);
      const driver = crash && !crash.smoked ? drivers.smoke(id) : undefined;
      if (crash && driver) crash.smoked = true;
      return driver;
    },
    battered: battered as ReadonlyMap<number, Wreck>,
    /** The body of a damaged car goes with its car on the lane. */
    follow(id: number, pose: Pose, speed: number) {
      const wreck = battered.get(id);
      if (wreck) place(wreck.body, pose, speed);
    },
    /**
     * REQ-082: at most so many damaged cars drive with a shape of their own. The farthest from all
     * eyes are whole again; nobody looks at them closely.
     */
    heal(most: number, eyes: readonly { readonly x: number; readonly z: number }[]) {
      const distance = ({ body }: Wreck) => awayFrom(eyes, body);
      const nearest = [...battered.values()].sort((a, b) => distance(a) - distance(b));
      for (const { id } of nearest.slice(Math.max(0, most))) {
        battered.delete(id);
        records.delete(id);
      }
    },
    damageOf: (id: number): CarDamage | undefined => records.get(id)?.damage,
    /** True while nobody drives the car: its hazard lights blink. */
    waits: (id: number): boolean => !battered.has(id) && records.get(id)?.drive === undefined,
    /** Adds a hit, a landing or a wall to the damage of the car. */
    hit({ id, x, y, z, speed }: WreckEvent, body: Body) {
      const record = recordOf(id);
      const [side, , along] = toBodyFrame(body, x, y, z);
      hurt(record.damage, { x: side, z: along, kmh: speed * 3.6 }, body);
      record.hitAt = Math.max(-1, Math.min(1, along / body.halfLength));
    },
    /**
     * One step of the drivers and of the cars that drive on. Returns the cars that have reached
     * their lane: they are no wrecks any more. `standing`: the hit cars that never left theirs.
     */
    step(
      dt: number,
      wrecks: readonly Wreck[],
      around: Around,
      standing: readonly Standing[] = [],
    ): Joined[] {
      time += dt;
      const joined: Joined[] = [];
      for (const { id, body } of wrecks) {
        battered.delete(id);
        const record = recordOf(id);
        // Hit on its way: it slides again, and the driver gets out once more.
        if (record.drive && !body.resting) {
          record.drive = undefined;
          drivers.getOut(id);
        }
      }
      const boxOf = ({ body }: Wreck) => ({ ...bodyBox(body), speed: 0, vx: body.vx, vz: body.vz });
      // The first cars in the list that can drive get the free places in the traffic.
      let places = MAX_BATTERED - battered.size;
      const own = wrecks.filter(({ id }) => !taken.has(id));
      const cars = own.map((wreck): DriverCar => {
        const { id, body } = wreck;
        const { damage, hitAt, stranded, drive } = recordOf(id);
        const crushed = wreck.press !== undefined;
        const able = body.face === "wheels" && !crushed && !stranded && drives(damage);
        const still = body.resting && !drive;
        if (able) places -= 1;
        const box = bodyBox(body);
        const crash = crashOf(id);
        return { id, box, still, hitAt, crushed, drives: able && places >= 0, crash };
      });
      for (const car of standing.filter(({ id }) => !taken.has(id)))
        cars.push({
          ...{ ...car, still: true, crushed: false, drives: true },
          crash: crashOf(car.id),
        });
      const all = [...around.boxes, ...wrecks.map(boxOf)];
      const { railings, players = [] } = around;
      const seen: DriverWorld = { boxes: all, inside, railings, playerFor: playerFor(players) };
      for (const cue of drivers.step(dt, cars, seen)) onCue(cue, false);
      for (const cue of robbed.step(dt, [...taken.values()], seen)) onCue(cue, true);
      for (const wreck of wrecks) {
        const { id, body } = wreck;
        const record = recordOf(id);
        if (!record.drive && drivers.ready(id) && body.resting) {
          const start = startDriveOn(graph, { x: body.x, z: body.z, heading: bodyHeading(body) });
          record.drive = start;
          record.stranded = !start;
          if (!start) drivers.getOut(id);
        }
        const { drive } = record;
        if (!drive) continue;
        const others = wrecks.filter((other) => other !== wreck && !isFlat(other)).map(boxOf);
        const people = [
          ...around.people,
          ...drivers.out.map(({ x, z }) => ({ x, z, radius: DRIVER_RADIUS })),
        ];
        const boxes = [...around.boxes, ...others];
        const done = steer(wreck, record, drive, dt, { boxes, people });
        if (!done) continue;
        record.drive = undefined;
        battered.set(id, wreck);
        joined.push({ wreck, lane: drive.lane, s: done.s, shift: done.shift, speed: drive.speed });
      }
      return joined;
    },
    /** Forgets the cars that are neither wrecks nor in the traffic. */
    keep(here: (id: number) => boolean) {
      for (const ids of [records, crashes, battered])
        for (const id of ids.keys()) if (!here(id)) ids.delete(id);
    },
  };
}

export type Aftermath = ReturnType<typeof createAftermath>;
