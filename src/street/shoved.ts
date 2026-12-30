// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: parked cars that a hard hit shoves away. Such a car takes over the push as in a hit of
 * two equal cars (pushBody in flight.ts; the traffic follows the real masses, impact.ts), slides and
 * turns on its wheels, and stays where it stops, until it is towed off a street (breakables.ts). On
 * its way it is out of the grid: it gives way to the player's vehicle and it stops at everything
 * that is in the grid. The traffic pushes back by itself (simulation.ts). Then it is solid again at
 * its new place. No three.js.
 */
import type { CarCollisionGrid, CollisionRing, CrashContact, Passing } from "../car/collision";
import type { Roof } from "../car/roof";
import { gridWall } from "../car/wreckWall";
import { CAR_SHAPES, paintOf, type CarShape } from "../cars/carShapes";
import {
  boxContact,
  closingFor,
  isOver,
  keepSpeed,
  lossFor,
  nearestOnBox,
  type Box,
  type CarBox,
  type MovingCar,
} from "../cars/collision";
import {
  bodyHeading,
  createBody,
  keepUpright,
  pushBody,
  stepBody,
  type FlightEvent,
} from "../cars/flight";
import { wreckHeight, type Wreck } from "../cars/pileup";
import { FLAT_HEIGHT, newPress, pressUnder } from "../cars/press";
import type { WreckHit } from "../cars/wrecks";
import type { OrientedSite } from "./furniture";
import type { PointXZ } from "./posts";
import { parkedBoxes, ringOf, variantAt } from "./parkedCars";
import type { Hull } from "./trunk";

/** The grid of the car, in which a parked car comes and goes. */
interface Solids<Item extends object> {
  readonly grid: CarCollisionGrid;
  readonly items: Iterable<Item>;
  add(
    footprint: CollisionRing,
    x: number,
    z: number,
    kind: "parked",
    passing: Passing,
  ): Item | undefined;
  remove(item: Item): void;
}

/** A hit on a parked car, for its dent; `index` is its row in the street data. */
export interface Knock extends WreckHit {
  readonly index: number;
}

/** The vehicle of a player; a tank `crushes`. */
type PressingHull = Hull & { readonly crushes?: boolean };

/** The height of a bumper (m), where cars touch. */
const BUMPER = 0.55;
/** A slower touch of a wall (m/s) leaves no dent and makes no sound. */
const SOFT = 1.5;
const OUTLINE = [
  [0, 0],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
const STILL = { vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };

/** The middle and the corners of a car, which must be out of view before it is towed away. */
export function boxOutline({ x, z, heading, halfLength, halfWidth }: Box): PointXZ[] {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return OUTLINE.map(([a, b]) => {
    const [along, side] = [a * halfLength, b * halfWidth];
    return [x + along * sin + side * cos, z + along * cos - side * sin];
  });
}

export function createParkedField<
  Item extends {
    readonly kind?: string;
    readonly bounds: Record<"minX" | "minZ" | "maxX" | "maxZ", number>;
  },
>(
  sites: readonly OrientedSite[],
  solids: Solids<Item>,
  groundAt: (x: number, z: number) => number,
) {
  /** Where each car is now, by its row. */
  const boxes: CarBox[] = parkedBoxes(sites);
  const rowOf = new Map<object, number>();
  for (const item of solids.items) {
    if (item.kind !== "parked") continue;
    const { minX, maxX, minZ, maxZ } = item.bounds;
    const [x, z] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
    rowOf.set(
      item,
      boxes.findIndex((box) => Math.hypot(box.x - x, box.z - z) < 0.01),
    );
  }
  const shoved = new Map<number, Wreck>();
  const moving = new Set<Wreck>();
  /** The cars that a tank stands or drives on (REQ-082). */
  const under = new Set<Wreck>();
  /** The rows of the cars that are no obstacle any more: flat ones and towed ones. */
  const cleared = new Set<number>();

  /** The way of one car through the grid: it stops at whatever stands there. */
  function wallFor({ halfLength, halfWidth }: Box) {
    const body = { length: 2 * halfLength, width: 2 * halfWidth, crushes: false };
    return gridWall(() => solids.grid, body);
  }

  /** The outline of the car where its body is now. */
  const boxOf = ({ id, body }: Wreck): CarBox => ({
    ...(boxes[id] as CarBox),
    x: body.x,
    z: body.z,
    heading: bodyHeading(body),
  });

  function carOf(index: number): Wreck {
    const { x, z, heading } = boxes[index] as Box;
    const variant = variantAt(index);
    const shape = CAR_SHAPES[variant] as CarShape;
    const car = shoved.get(index) ?? {
      id: index,
      variant,
      paint: paintOf(variant, index),
      body: createBody({ x, z, heading, speed: 0 }, shape, groundAt(x, z)),
      ...{ startX: x, startZ: z, unseen: 0, hitAt: 0 },
    };
    shoved.set(index, car);
    return car;
  }

  /** Moves a car out of the hull. Where something stops it, it stands still and reports the hit. */
  function makeRoom(car: Wreck, hull: Hull): Pick<FlightEvent, "speed" | "normal">[] {
    const box = boxOf(car);
    const { body } = car;
    const contact = boxContact(box, {
      ...hull,
      halfLength: hull.length / 2,
      halfWidth: hull.width / 2,
    });
    if (!contact) return [];
    const x = box.x + contact.nx * contact.depth;
    const z = box.z + contact.nz * contact.depth;
    const stop = wallFor(box)(box, { ...box, x, z });
    if (!stop) {
      Object.assign(body, { x, z });
      return [];
    }
    const { normal } = stop;
    const speed = -(body.vx * normal[0] + body.vz * normal[1]);
    Object.assign(body, { x: stop.x, z: stop.z, resting: true, ...STILL });
    return [{ speed, normal }];
  }

  /**
   * The outline after the step, always clear of what is in the grid: a car that turns beside a wall
   * is moved off it, and one without room to turn stops as it was.
   */
  function settled(car: Wreck): CarBox {
    const { body } = car;
    const wall = wallFor(boxes[car.id] as Box);
    let box = boxOf(car);
    const freed = wall(box, box);
    if (!freed) return box;
    box = { ...box, x: freed.x, z: freed.z };
    if (wall(box, box)) {
      box = boxes[car.id] as CarBox;
      const turn = { qx: 0, qy: Math.sin(box.heading / 2), qz: 0, qw: Math.cos(box.heading / 2) };
      Object.assign(body, { ...STILL, ...turn, resting: true });
    }
    Object.assign(body, { x: box.x, z: box.z });
    return box;
  }

  /**
   * True when the hull stands so tight between the shoved car and other things of the grid that
   * nothing can push it out. It could not drive away either, so the car must not be solid yet.
   */
  function pinned(box: Box, { x, z, heading, length, width }: Hull) {
    const sides = { halfLength: length / 2, halfWidth: width / 2 };
    if (!boxContact(box, { x, z, heading, ...sides })) return false;
    const wall = gridWall(() => solids.grid, { length, width, crushes: false });
    const at = { x, z, heading };
    const freed = wall(at, at);
    return freed !== undefined && wall({ ...at, ...freed }, { ...at, ...freed }) !== undefined;
  }

  /** The car is an obstacle where it is now. False when a vehicle could not get out of it. */
  function makeSolid({ id }: Wreck, hulls: readonly Hull[]): boolean {
    const box = boxes[id] as CarBox;
    const item = solids.add(ringOf(box), 0, 0, "parked", { top: box.height });
    if (hulls.some((hull) => pinned(box, hull))) {
      solids.remove(item as Item);
      return false;
    }
    if (item) rowOf.set(item, id);
    return true;
  }

  /**
   * REQ-082: a tank presses down the cars under it. A car that every vehicle has left is solid again,
   * as high as it still is, unless it is flat. Returns the cars that have changed.
   */
  function pressCars(hulls: readonly PressingHull[]): Wreck[] {
    const isOn = (hull: Hull, box: CarBox) =>
      boxContact({ ...hull, halfLength: hull.length / 2, halfWidth: hull.width / 2 }, box);
    return [...under].filter((car) => {
      const { id, press } = car;
      const box = boxes[id] as CarBox;
      const on = hulls.filter((hull) => isOn(hull, box));
      if (on.length === 0) {
        under.delete(car);
        if (box.height <= FLAT_HEIGHT) return false;
        makeSolid(car, []);
        cleared.delete(id);
        return false;
      }
      const pressing = on.filter((hull) => hull.crushes && !isOver(hull, box));
      const flatter = pressing.filter((hull) => press && pressUnder(press, box, hull));
      if (flatter.length === 0) return false;
      boxes[id] = { ...box, height: wreckHeight(car) };
      return true;
    });
  }

  /** The dent of a hit at a wall, on the side of the car that touched it. */
  function knockOf(
    { id }: Wreck,
    { speed, normal }: Pick<FlightEvent, "speed" | "normal">,
  ): Knock | undefined {
    if (!normal || speed < SOFT) return undefined;
    const box = boxes[id] as Box;
    const { x, z } = nearestOnBox(box, box.x - normal[0] * 9, box.z - normal[1] * 9);
    return { index: id, x, y: groundAt(x, z) + BUMPER, z, speed, dent: [normal[0], 0, normal[1]] };
  }

  return {
    /** The row of the parked car that is this obstacle of the grid. */
    rowOf: (obstacle: object): number | undefined => rowOf.get(obstacle),
    /** Where each parked car is now, by its row. */
    boxes: boxes as readonly Box[],
    /** The cars that have left their place. */
    get shoved(): readonly Wreck[] {
      return [...shoved.values()];
    },
    /** False for a car that is flat or was towed away. */
    stands: (index: number): boolean => !cleared.has(index),
    /**
     * Shoves the car `index` away. Returns the share of its speed that the vehicle keeps, and the
     * dent of the car.
     */
    shove(
      item: Item,
      index: number,
      { point, normal, impactSpeed }: CrashContact,
      vehicle: Pick<MovingCar, "heading" | "speed" | "tyres"> & { readonly mass: number },
    ): { keep: number; knock: Knock } {
      solids.remove(item);
      rowOf.delete(item);
      const car = carOf(index);
      const { body } = car;
      const closing = closingFor(impactSpeed, vehicle.mass);
      const impulse = pushBody(body, { point, normal, closing });
      // A parked car stays on its wheels: it does not fly as a car of the traffic does.
      Object.assign(body, { vy: 0, wx: 0, wz: 0, time: 0, still: 0, resting: false });
      moving.add(car);
      const left = keepSpeed(vehicle, normal, lossFor(impulse, vehicle.mass));
      const [x, z] = point;
      const dent = [0 - normal[0], 0, 0 - normal[1]] as const;
      return {
        keep: Math.min(1, Math.max(0, left / vehicle.speed)),
        knock: { index, x, y: groundAt(x, z) + BUMPER, z, speed: impactSpeed, dent },
      };
    },
    /** REQ-067: the parked cars that a vehicle may come down on. */
    roofs: (): Roof[] =>
      boxes.flatMap((box, id) => (cleared.has(id) ? [] : [{ ...box, kind: "parked", id }])),
    /**
     * REQ-067: a vehicle of `mass` kg comes down on the car at `speed` m/s. That dents it from above
     * and does not move it.
     */
    press(index: number, [x, z]: CrashContact["point"], speed: number, mass: number): Knock {
      const still = !shoved.has(index);
      const { body } = carOf(index);
      if (still) body.resting = true;
      const y = body.y + body.halfHeight;
      return { index, x, y, z, speed: closingFor(speed, mass), dent: [0, -1, 0] };
    },
    /**
     * One fixed step: the cars that moved, and their hits at walls. One of the `vehicles` in the air
     * over a car does not push it. One that `crushes` presses down the cars under it.
     */
    step(...vehicles: readonly PressingHull[]): { slid: readonly Wreck[]; knocks: Knock[] } {
      const slid = [...moving];
      const flatter = vehicles.length > 0 ? pressCars(vehicles) : [];
      const knocks: Knock[] = [];
      for (const car of slid) {
        const { body, id } = car;
        const before = boxes[id] as CarBox;
        const hulls = vehicles.filter((vehicle) => !isOver(vehicle, before));
        const wall = wallFor(before);
        keepUpright(body, groundAt);
        const events = [
          ...stepBody(body, { groundAt, wall }),
          ...hulls.flatMap((hull) => makeRoom(car, hull)),
        ];
        boxes[id] = settled(car);
        for (const event of events) {
          const knock = knockOf(car, event);
          if (knock) knocks.push(knock);
        }
        if (!body.resting) continue;
        if (makeSolid(car, hulls)) moving.delete(car);
      }
      return { slid: [...slid, ...flatter], knocks };
    },
    /**
     * REQ-058, REQ-082: a tank touches the car, which is no obstacle any more. It stays where it is,
     * and each step presses down what is under the tank.
     */
    flatten(index: number) {
      cleared.add(index);
      const car = carOf(index);
      Object.assign(car.body, { ...STILL, resting: true });
      car.press ??= newPress(car.variant);
      moving.delete(car);
      under.add(car);
    },
    /** A shoved car that stands leaves the world. Its row stays, as a box without a size. */
    tow(index: number) {
      cleared.add(index);
      under.delete(carOf(index));
      shoved.delete(index);
      boxes[index] = { ...(boxes[index] as CarBox), halfLength: 0, halfWidth: 0 };
      for (const [item, row] of rowOf) if (row === index) solids.remove(item as Item);
    },
  };
}
