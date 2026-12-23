// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-039: traffic cars thrown by the player's car. Each wreck is a rigid body (flight.ts) that
 * leaves its lane: it flies, knocks other traffic cars away (chain hits), shares pushes with
 * other wrecks, and is taken away once it rests out of view (the wreck rule of REQ-026). No
 * three.js: wrecks.ts draws them.
 */
import { CAR_SHAPES } from "./carShapes";
import { boxContact, nearestOnBox, type Box, type Velocity } from "./collision";
import {
  RESTITUTION,
  bodyBox,
  bodyHeading,
  bottomHeight,
  createBody,
  pushBody,
  stepBody,
  FLIGHT_STEP,
  type Body,
  type FlightEvent,
  type FlightWorld,
  type Pose2,
  type Push,
} from "./flight";

/** At most this many wrecks at once (a pile-up); each is one draw call, two with its shadow. */
export const MAX_WRECKS = 6;
/** A resting wreck out of view this long (s) is taken off the road. */
export const UNSEEN_SECONDS = 1;
/** A wreck hit this recently (s) is kept even when all MAX_WRECKS are taken. */
export const KEEP_HIT_SECONDS = 1;
/** A wreck whose lowest corner is higher than this (m) passes over cars. */
export const CLEARS_CARS = 1.4;
/** Height (m) of a bumper above the ground, where cars touch. */
export const BUMPER_HEIGHT = 0.55;
/** A tank presses a car flat in this time (s), down to this share of its height (REQ-058). */
export const CRUSH_SECONDS = 0.35;
const FLAT_SHARE = 0.34;
/** The tank pushes a car along with this share of its speed before it is on top. */
const CRUSH_PUSH = 0.45;
/** A wreck slower than this (m/s) does not hit traffic cars. */
const MOVING = 0.5;

/** What the pile-up needs to know of a traffic car. */
export interface ThrownCar {
  readonly id: number;
  /** Index into CAR_SHAPES. */
  readonly variant: number;
  readonly paint: number;
  /** m/s along its heading. */
  readonly speed: number;
}

/** A traffic car still on its lane, with its box (for chain hits). */
export interface LaneCar {
  readonly car: ThrownCar;
  readonly box: Box & Velocity;
}

export interface Wreck {
  readonly id: number;
  readonly variant: number;
  readonly paint: number;
  readonly body: Body;
  /** Where it was first hit. */
  readonly startX: number;
  readonly startZ: number;
  /** Seconds out of view. */
  unseen: number;
  /** Simulated seconds of the last hit. */
  hitAt: number;
  /** How far a tank has pressed it down, from 0 to 1; undefined without a tank. */
  crushed?: number;
}

/** Share of its height that a car keeps while a tank rolls over it. */
export function crushScale(crushed: number): number {
  return 1 - (1 - FLAT_SHARE) * crushed;
}

/** A throw, a new hit, or a landing, wall hit or scrape of a wreck (see FlightEvent). */
export interface WreckEvent {
  readonly kind: "thrown" | "hit" | FlightEvent["kind"];
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Closing speed of a throw or hit, else as in FlightEvent, in m/s. */
  readonly speed: number;
  /** Unit world direction in which the hit pushes the body in (for its dent). */
  readonly dent: readonly [number, number, number];
}

export type Pileup = ReturnType<typeof createPileup>;

export function createPileup(
  world: FlightWorld,
  onEvent?: (event: WreckEvent) => void,
  max = MAX_WRECKS,
) {
  let wrecks: Wreck[] = [];
  let time = 0;

  function report(kind: WreckEvent["kind"], id: number, push: Push) {
    const [x, z] = push.point;
    const y = world.groundAt(x, z) + BUMPER_HEIGHT;
    // 0 - n keeps a zero positive.
    const dent = [0 - push.normal[0], 0, 0 - push.normal[1]] as const;
    onEvent?.({ kind, id, x, y, z, speed: push.closing, dent });
  }

  /** Makes room by giving up the resting wreck out of view longest; false when none may go. */
  function makeRoom(): boolean {
    if (wrecks.length < max) return true;
    const spare = wrecks.filter(
      ({ body, hitAt }) => body.resting && time - hitAt >= KEEP_HIT_SECONDS - 1e-9,
    );
    if (spare.length === 0) return false;
    const oldest = spare.reduce((a, b) => (b.unseen > a.unseen ? b : a));
    wrecks = wrecks.filter((wreck) => wreck !== oldest);
    return true;
  }

  function throwCar(car: ThrownCar, pose: Pose2, push: Push) {
    if (!makeRoom()) return undefined;
    const shape = CAR_SHAPES[car.variant] ?? CAR_SHAPES[0];
    const body = createBody({ ...pose, speed: car.speed }, shape, world.groundAt(pose.x, pose.z));
    const wreck: Wreck = {
      id: car.id,
      variant: car.variant,
      paint: car.paint,
      body,
      startX: pose.x,
      startZ: pose.z,
      unseen: 0,
      hitAt: time,
    };
    wrecks.push(wreck);
    const impulse = pushBody(body, push);
    report("thrown", car.id, push);
    return { wreck, impulse };
  }

  /** Low enough to hit cars, the player's car and people. */
  function low(body: Body) {
    return bottomHeight(body, world.groundAt) <= CLEARS_CARS;
  }

  /** A wreck runs into a traffic car: it throws it, or bounces off it when there is no room. */
  function chain(wreck: Wreck, lane: LaneCar): boolean {
    const box = bodyBox(wreck.body);
    const contact = boxContact(box, lane.box);
    if (!contact) return false;
    const { body } = wreck;
    const carX = lane.box.vx ?? lane.box.speed * Math.sin(lane.box.heading);
    const carZ = lane.box.vz ?? lane.box.speed * Math.cos(lane.box.heading);
    // The contact normal moves the wreck away from the car.
    const closing = -((body.vx - carX) * contact.nx + (body.vz - carZ) * contact.nz);
    body.x += contact.nx * contact.depth;
    body.z += contact.nz * contact.depth;
    if (closing <= 0) return false;
    const near = nearestOnBox(lane.box, body.x, body.z);
    const push = {
      point: [near.x, near.z] as const,
      normal: [contact.nx, contact.nz] as const,
      closing,
    };
    const thrown = throwCar(lane.car, lane.box, push);
    const impulse = thrown ? thrown.impulse : (1 + RESTITUTION) * closing;
    body.vx += impulse * contact.nx;
    body.vz += impulse * contact.nz;
    return thrown !== undefined;
  }

  /** Two wrecks touch: they share the push (equal masses) and move apart. */
  function bump(a: Wreck, b: Wreck) {
    const boxB = bodyBox(b.body);
    const contact = boxContact(bodyBox(a.body), boxB);
    if (!contact) return;
    const half = contact.depth / 2;
    a.body.x += contact.nx * half;
    a.body.z += contact.nz * half;
    b.body.x -= contact.nx * half;
    b.body.z -= contact.nz * half;
    const closing = -((a.body.vx - b.body.vx) * contact.nx + (a.body.vz - b.body.vz) * contact.nz);
    if (closing <= 0) return;
    const near = nearestOnBox(boxB, a.body.x, a.body.z);
    const impulse = pushBody(b.body, {
      point: [near.x, near.z],
      normal: [contact.nx, contact.nz],
      closing,
    });
    a.body.vx += impulse * contact.nx;
    a.body.vz += impulse * contact.nz;
    a.body.resting = false;
    b.hitAt = time;
  }

  return {
    get wrecks(): readonly Wreck[] {
      return wrecks;
    },
    /**
     * REQ-058: a tank rolls over the wreck. It stands on its wheels, slides on with a part of
     * the tank's speed (vx, vz) and is pressed flat.
     */
    crush(wreck: Wreck, push: Push, [vx, vz]: readonly [number, number]) {
      const { body } = wreck;
      const heading = bodyHeading(body);
      Object.assign(body, {
        y: world.groundAt(body.x, body.z) + body.halfHeight,
        ...{ vx: vx * CRUSH_PUSH, vy: 0, vz: vz * CRUSH_PUSH, wx: 0, wy: 0, wz: 0 },
        ...{ qx: 0, qy: Math.sin(heading / 2), qz: 0, qw: Math.cos(heading / 2) },
        ...{ resting: false, still: 0, face: "wheels" },
      });
      wreck.crushed = 0;
      wreck.hitAt = time;
      report("hit", wreck.id, push);
    },
    /** Takes away the oldest wreck when no more may be made, so that the next throw works. */
    forceRoom() {
      if (!makeRoom()) wrecks = wrecks.slice(1);
    },
    has(id: number) {
      return wrecks.some((wreck) => wreck.id === id);
    },
    /**
     * Throws a traffic car hit at `push`: it leaves its lane as a wreck. Undefined when all
     * MAX_WRECKS are taken and none may go. Returns the impulse per unit mass for the hitter.
     */
    throwCar,
    /**
     * Pushes a wreck the player's car touches; a crash (`crash` true) counts as a new hit and is
     * reported. Returns the impulse per unit mass for the hitter.
     */
    push(wreck: Wreck, push: Push, crash = true): number {
      if (crash) {
        wreck.hitAt = time;
        report("hit", wreck.id, push);
      }
      return pushBody(wreck.body, push);
    },
    /**
     * One fixed step of every wreck. Returns the IDs of the traffic cars that wrecks knocked
     * off their lanes; they are wrecks now.
     */
    step(traffic: readonly LaneCar[]): number[] {
      time += FLIGHT_STEP;
      const thrown: number[] = [];
      for (const wreck of [...wrecks]) {
        if (wreck.crushed !== undefined)
          wreck.crushed = Math.min(1, wreck.crushed + FLIGHT_STEP / CRUSH_SECONDS);
        for (const event of stepBody(wreck.body, world)) {
          const { normal, ...rest } = event;
          const dent = normal ? ([normal[0], 0, normal[1]] as const) : ([0, 1, 0] as const);
          onEvent?.({ ...rest, id: wreck.id, dent });
        }
        const { body } = wreck;
        if (body.resting || Math.hypot(body.vx, body.vz) < MOVING || !low(body)) continue;
        for (const lane of traffic) {
          if (thrown.includes(lane.car.id) || this.has(lane.car.id)) continue;
          if (chain(wreck, lane)) thrown.push(lane.car.id);
        }
      }
      const flat = wrecks.filter(({ body }) => low(body));
      for (let i = 0; i < flat.length; i++) {
        for (let j = i + 1; j < flat.length; j++) bump(flat[i] as Wreck, flat[j] as Wreck);
      }
      return thrown;
    },
    /**
     * Counts the time each wreck is out of view and takes away resting wrecks unseen for
     * UNSEEN_SECONDS. Returns their IDs.
     */
    sweep(seconds: number, canSee: (x: number, z: number) => boolean): number[] {
      const gone: number[] = [];
      for (const wreck of wrecks) {
        wreck.unseen = canSee(wreck.body.x, wreck.body.z) ? 0 : wreck.unseen + seconds;
        if (wreck.body.resting && wreck.unseen > UNSEEN_SECONDS) gone.push(wreck.id);
      }
      wrecks = wrecks.filter(({ id }) => !gone.includes(id));
      return gone;
    },
    /** The footprint, velocity and ID of each wreck; `low` while it can touch cars. */
    boxes() {
      return wrecks.map(({ id, body }) => ({
        ...bodyBox(body),
        id,
        speed: 0,
        vx: body.vx,
        vz: body.vz,
        low: low(body),
      }));
    },
    remove(id: number) {
      wrecks = wrecks.filter((wreck) => wreck.id !== id);
    },
  };
}
