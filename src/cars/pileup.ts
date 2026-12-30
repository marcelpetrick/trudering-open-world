// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-039: traffic cars thrown by the player's car. Each wreck is a rigid body (flight.ts) that
 * leaves its lane: it flies, knocks other traffic cars away (chain hits), shares pushes with
 * other wrecks, and is taken away once it rests out of view (the wreck rule of REQ-026). No
 * three.js: wrecks.ts draws them.
 */
import { ALL_SHAPES, heightOf } from "./carShapes";
import { boxContact, touchPoint, type Box, type Velocity } from "./collision";
import {
  bodyBox,
  bodyHeading,
  bottomHeight,
  createBody,
  keepUpright,
  pointSpeed,
  stand,
  stepBody,
  FLIGHT_STEP,
  PRESSED_LEAN,
  type Body,
  type FlightEvent,
  type FlightWorld,
  type Pose2,
  type Push,
} from "./flight";
import { BOUNCE, NUDGE, strikeBody, type Hit, type Struck } from "./impact";
import { FLAT_HEIGHT, newPress, pressHeight, pressUnder, type Press } from "./press";

/** At most this many wrecks at once (a pile-up, REQ-088); each is one draw call. */
export const MAX_WRECKS = 8;
/** A resting wreck out of view this long (s) is taken off the road. */
export const UNSEEN_SECONDS = 1;
/** A wreck hit this recently (s) is kept even when all MAX_WRECKS are taken. */
export const KEEP_HIT_SECONDS = 1;
/** A wreck whose lowest corner is higher than this (m) passes over people and the player's car. */
export const CLEARS_CARS = 1.4;
/** Height (m) of a bumper above the ground, where cars touch. */
export const BUMPER_HEIGHT = 0.55;
/** The tank pushes a car along with this share of its speed before a track holds it (REQ-082). */
const CRUSH_PUSH = 0.1;
/** A car that is pressed along rolls and slides easily for this long (s) after each touch. */
const PRESS_SECONDS = 0.25;
/** A wreck slower than this (m/s) does not hit traffic cars. */
const MOVING = 0.5;
/** From this closing speed (m/s) a wreck that hits another car gets a dent too (REQ-068). */
const DENTS = 3;

/** What the pile-up needs to know of a traffic car. */
export interface ThrownCar {
  readonly id: number;
  /** Index into ALL_SHAPES. */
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
  /** What a tank has pressed down (REQ-082); undefined without a tank. */
  press?: Press;
}

/** How high (m) a wreck is as it lies: on its wheels, on its side or on its roof, maybe flat. */
export function wreckHeight({ body, press }: Pick<Wreck, "body" | "press">): number {
  if (press) return pressHeight(press);
  return 2 * (body.face === "side" ? body.halfWidth : body.halfHeight);
}

/** REQ-082: a tank has pressed all of the car down: it stops nobody and is no roof. */
export const isFlat = (wreck: Pick<Wreck, "body" | "press">): boolean =>
  wreck.press !== undefined && wreckHeight(wreck) <= FLAT_HEIGHT;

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

/** `holds` is true for a wreck that may not make room: its driver stands beside it (REQ-088). */
export function createPileup(
  world: FlightWorld,
  onEvent?: (event: WreckEvent) => void,
  max = MAX_WRECKS,
  holds: (id: number) => boolean = () => false,
) {
  let wrecks: Wreck[] = [];
  let time = 0;

  function report(
    kind: WreckEvent["kind"],
    id: number,
    push: Pick<Hit, "point" | "normal">,
    speed: number,
  ) {
    const [x, z] = push.point;
    const y = world.groundAt(x, z) + BUMPER_HEIGHT;
    // 0 - n keeps a zero positive.
    const dent = [0 - push.normal[0], 0, 0 - push.normal[1]] as const;
    onEvent?.({ kind, id, x, y, z, speed, dent });
  }

  /**
   * The wrecks that make room for one more: resting ones, those out of view longest first. Undefined
   * when there are too few of them. REQ-088: nothing disappears in view or beside its driver.
   */
  function givenUp(): Wreck[] | undefined {
    const needed = Math.max(0, wrecks.length + 1 - max);
    const spare = wrecks.filter(
      ({ id, body, hitAt, unseen }) =>
        unseen > 0 && body.resting && time - hitAt >= KEEP_HIT_SECONDS - 1e-9 && !holds(id),
    );
    if (spare.length < needed) return undefined;
    return spare.sort((a, b) => b.unseen - a.unseen).slice(0, needed);
  }

  /** Makes room for one more wreck; false when there is none. */
  function makeRoom(): boolean {
    const gone = givenUp();
    if (gone) wrecks = wrecks.filter((wreck) => !gone.includes(wreck));
    return gone !== undefined;
  }

  /** Makes a wreck of a car, which moves on as it did. */
  function add(car: ThrownCar, pose: Pose2): Wreck {
    const shape = ALL_SHAPES[car.variant] ?? ALL_SHAPES[0];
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
    return wreck;
  }

  /** Takes a traffic car off its lane. Undefined without room for it. */
  const derail = (car: ThrownCar, pose: Pose2) => (makeRoom() ? add(car, pose) : undefined);

  function throwCar(car: ThrownCar, pose: Pose2, hit: Hit, crash = true) {
    const wreck = derail(car, pose);
    if (!wreck) return undefined;
    const { body } = wreck;
    const struck = strikeBody(body, hit);
    if (crash) report("thrown", car.id, hit, struck.closing);
    else body.pressed = PRESS_SECONDS;
    return { wreck, ...struck };
  }

  const bottomOf = (body: Body) => bottomHeight(body, world.groundAt);

  /** The hit that a sliding body gives at the point. */
  function hitOf(
    body: Body,
    point: readonly [number, number],
    normal: readonly [number, number],
  ): Hit {
    const [vx, vz] = pointSpeed(body, ...point);
    return { point, normal, mass: body.mass, vx, vz, body };
  }

  /** The wreck that hits another car is dented at the same place, from the other side. */
  function dentHitter({ id }: Wreck, { point, normal: [nx, nz] }: Hit, closing: number) {
    if (closing >= DENTS) report("hit", id, { point, normal: [-nx, -nz] }, closing);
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
    const hit = hitOf(body, touchPoint(box, lane.box, contact), [contact.nx, contact.nz]);
    body.x += contact.nx * contact.depth;
    body.z += contact.nz * contact.depth;
    if (closing <= 0) return false;
    dentHitter(wreck, hit, closing);
    if (throwCar(lane.car, lane.box, hit)) return true;
    body.vx += (1 + BOUNCE) * closing * contact.nx;
    body.vz += (1 + BOUNCE) * closing * contact.nz;
    return false;
  }

  /** Two wrecks touch: they share the push by their masses and move apart. */
  function bump(a: Wreck, b: Wreck) {
    const [boxA, boxB] = [bodyBox(a.body), bodyBox(b.body)];
    const contact = boxContact(boxA, boxB);
    if (!contact) return;
    const hit = hitOf(a.body, touchPoint(boxA, boxB, contact), [contact.nx, contact.nz]);
    const half = contact.depth / 2;
    a.body.x += contact.nx * half;
    a.body.z += contact.nz * half;
    b.body.x -= contact.nx * half;
    b.body.z -= contact.nz * half;
    const { closing } = strikeBody(b.body, hit);
    if (closing > 0) b.hitAt = time;
    if (closing >= DENTS) report("hit", b.id, hit, closing);
    dentHitter(a, hit, closing);
    // What presses one car along presses the next one along too.
    const pressed = Math.max(a.body.pressed, b.body.pressed);
    a.body.pressed = b.body.pressed = pressed;
  }

  return {
    get wrecks(): readonly Wreck[] {
      return wrecks;
    },
    /**
     * REQ-058: a tank rolls over the wreck. It stands on its wheels and slides a little, with a
     * small part of the tank's speed (vx, vz). Then `press` flattens it.
     */
    crush(wreck: Wreck, push: Push, [vx, vz]: readonly [number, number]) {
      const { body } = wreck;
      stand(body);
      Object.assign(body, {
        y: world.groundAt(body.x, body.z) + body.halfHeight,
        ...{ vx: vx * CRUSH_PUSH, vy: 0, vz: vz * CRUSH_PUSH, wy: 0 },
        ...{ resting: false, still: 0 },
      });
      wreck.press = newPress(wreck.variant);
      wreck.hitAt = time;
      report("hit", wreck.id, push, push.closing);
    },
    /** REQ-082: the tank over the wreck presses down what is under it now. */
    press({ body }: Wreck, press: Press, hull: Pose2) {
      pressUnder(press, { x: body.x, z: body.z, heading: bodyHeading(body) }, hull);
    },
    /**
     * REQ-067: the player's car comes down on a car, a traffic car (`lane`) or the wreck with this
     * ID, at `closing` m/s. That dents it from above and does not move it. False without room for
     * one more wreck, or without the car.
     */
    pressDown(id: number, lane: LaneCar | undefined, [x, z]: Push["point"], closing: number) {
      const wreck = lane ? derail(lane.car, lane.box) : wrecks.find((one) => one.id === id);
      if (!wreck) return false;
      const { body } = wreck;
      Object.assign(body, { resting: false, still: 0, time: 0 });
      wreck.hitAt = time;
      const y = body.y + body.halfHeight;
      const kind = lane ? "thrown" : "hit";
      onEvent?.({ kind, id, x, y, z, speed: closing, dent: [0, -1, 0] });
      return true;
    },
    /** REQ-088: true when one more car can be thrown now. Without room a hit car only stalls. */
    wreckRoom: (): boolean => givenUp() !== undefined,
    /**
     * REQ-082: a car that was not in the traffic is a wreck from now on, also without room for it: ask
     * `wreckRoom` first.
     */
    take(car: ThrownCar, pose: Pose2) {
      makeRoom();
      add(car, pose);
    },
    has(id: number) {
      return wrecks.some((wreck) => wreck.id === id);
    },
    /**
     * Throws a traffic car hit at `push`: it leaves its lane as a wreck. Undefined when all
     * MAX_WRECKS are taken and none may go. Without `crash` it is only pressed off its lane, and
     * nobody hears of it. Returns what the hitter gets (Struck).
     */
    throwCar,
    /**
     * Pushes a wreck the player's car touches; a crash (`crash` true) counts as a new hit and is
     * reported. A vehicle that keeps touching it presses it along. Returns what the hitter gets.
     */
    push(wreck: Wreck, hit: Hit, crash = true): Struck {
      const struck = strikeBody(wreck.body, hit);
      if (crash) {
        wreck.hitAt = time;
        report("hit", wreck.id, hit, struck.closing);
      } else if (struck.closing >= NUDGE) wreck.body.pressed = PRESS_SECONDS;
      return struck;
    },
    /**
     * One fixed step of every wreck. Returns the IDs of the traffic cars that wrecks knocked
     * off their lanes; they are wrecks now.
     */
    step(traffic: readonly LaneCar[]): number[] {
      time += FLIGHT_STEP;
      const thrown: number[] = [];
      for (const wreck of [...wrecks]) {
        // Its flat form fits only to a car on its wheels.
        if (wreck.press && !wreck.body.resting)
          keepUpright(wreck.body, world.groundAt, PRESSED_LEAN);
        for (const event of stepBody(wreck.body, world)) {
          const { normal, ...rest } = event;
          const dent = normal ? ([normal[0], 0, normal[1]] as const) : ([0, 1, 0] as const);
          onEvent?.({ ...rest, id: wreck.id, dent });
        }
        const { body } = wreck;
        // A flat car stops nobody, and nobody stops at it.
        if (body.resting || isFlat(wreck) || Math.hypot(body.vx, body.vz) < MOVING) continue;
        const bottom = bottomOf(body);
        for (const lane of traffic) {
          if (bottom > heightOf(lane.car.variant)) continue;
          if (thrown.includes(lane.car.id) || this.has(lane.car.id)) continue;
          if (chain(wreck, lane)) thrown.push(lane.car.id);
        }
      }
      const solid = wrecks.filter((wreck) => !isFlat(wreck));
      const spans = solid.map((wreck) => {
        const bottom = bottomOf(wreck.body);
        return { wreck, bottom, top: bottom + wreckHeight(wreck) };
      });
      spans.forEach((a, i) => {
        for (const b of spans.slice(i + 1))
          if (a.bottom <= b.top && b.bottom <= a.top) bump(a.wreck, b.wreck);
      });
      return thrown;
    },
    /**
     * Counts the time each wreck is out of view and takes away resting wrecks unseen for
     * UNSEEN_SECONDS. Returns their IDs. One that `stays` counts as in view.
     */
    sweep(
      seconds: number,
      canSee: (x: number, z: number, halfLength: number) => boolean,
      stays: (id: number) => boolean = () => false,
    ): number[] {
      const gone: number[] = [];
      for (const wreck of wrecks) {
        const { id, body } = wreck;
        const seen = canSee(body.x, body.z, body.halfLength) || stays(id);
        wreck.unseen = seen ? 0 : wreck.unseen + seconds;
        if (body.resting && wreck.unseen > UNSEEN_SECONDS) gone.push(id);
      }
      wrecks = wrecks.filter(({ id }) => !gone.includes(id));
      return gone;
    },
    /**
     * The footprint, height, velocity and ID of each wreck; `low` while it can touch people and the
     * player's car, `flat` once a tank has pressed all of it down.
     */
    boxes() {
      return wrecks.map((wreck) => {
        const { id, body } = wreck;
        return {
          ...bodyBox(body),
          height: wreckHeight(wreck),
          flat: isFlat(wreck),
          id,
          speed: 0,
          vx: body.vx,
          vz: body.vz,
          low: bottomOf(body) <= CLEARS_CARS,
        };
      });
    },
    remove(id: number) {
      wrecks = wrecks.filter((wreck) => wreck.id !== id);
    },
  };
}
