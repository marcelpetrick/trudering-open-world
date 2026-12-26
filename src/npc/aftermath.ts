// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: what happens after a crash of a traffic car: its damage (crashDamage.ts), its driver
 * (drivers.ts) and its way back into the traffic (driveOn.ts). A car that cannot drive, or finds no
 * way, waits for the tow truck: it goes once nobody looks (REQ-026). Pure state.
 */
import { boxContact, circleOutOfBox, type Box, type Velocity } from "../cars/collision";
import { drives, hurt, newDamage, type CarDamage } from "../cars/crashDamage";
import { startDriveOn, stepDriveOn, type DriveOn } from "./driveOn";
import { DRIVER_RADIUS, createDrivers, type Driver } from "./drivers";
import { bodyBox, bodyHeading, toBodyFrame, type Body, type FlightWorld } from "../cars/flight";
import type { Pose, RoadGraph } from "./graph";
import { isFlat, type Wreck, type WreckEvent } from "../cars/pileup";

/** At most so many damaged cars drive in the traffic: each one is a draw call of its own. */
export const MAX_BATTERED = 4;
/** A car that drives on keeps this far (m) from everything. */
const GAP = 0.3;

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
  onComplain: (driver: Driver) => void,
) {
  const records = new Map<number, CrashRecord>();
  const drivers = createDrivers();
  /** The damaged cars that drive in the traffic again. */
  const battered = new Map<number, Wreck>();

  function recordOf(id: number): CrashRecord {
    const record = records.get(id) ?? { damage: newDamage(), hitAt: 0, stranded: false };
    records.set(id, record);
    return record;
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
      return drivers.out;
    },
    battered: battered as ReadonlyMap<number, Wreck>,
    /** The body of a damaged car goes with its car on the lane. */
    follow(id: number, pose: Pose, speed: number) {
      const wreck = battered.get(id);
      if (wreck) place(wreck.body, pose, speed);
    },
    /**
     * REQ-082: at most so many damaged cars drive with a shape of their own. The farthest from the
     * eye are whole again; nobody looks at them closely.
     */
    heal(most: number, eye: { readonly x: number; readonly z: number }) {
      const distance = ({ body }: Wreck) => Math.hypot(body.x - eye.x, body.z - eye.z);
      const nearest = [...battered.values()].sort((a, b) => distance(a) - distance(b));
      for (const { id } of nearest.slice(most)) {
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
     * their lane: they are no wrecks any more.
     */
    step(dt: number, wrecks: readonly Wreck[], around: Around): Joined[] {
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
      const cars = wrecks.map((wreck) => {
        const { id, body } = wreck;
        const { damage, hitAt, stranded, drive } = recordOf(id);
        const crushed = wreck.press !== undefined;
        const able = body.face === "wheels" && !crushed && !stranded && drives(damage);
        const still = body.resting && !drive;
        if (able) places -= 1;
        return { id, box: bodyBox(body), still, hitAt, crushed, drives: able && places >= 0 };
      });
      const all = [...around.boxes, ...wrecks.map(boxOf)];
      const { railings } = around;
      for (const driver of drivers.step(dt, cars, { boxes: all, inside, railings }))
        onComplain(driver);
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
      for (const id of records.keys()) if (!here(id)) records.delete(id);
      for (const id of battered.keys()) if (!here(id)) battered.delete(id);
    },
  };
}

export type Aftermath = ReturnType<typeof createAftermath>;
