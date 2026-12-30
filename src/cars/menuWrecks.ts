// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: the red cars, the buggies and the school buses of the traffic after a hit (REQ-039, REQ-068).
 * They stay in the meshes of their type (menuCars.ts), so a hit costs no draw call. The sheet folds and
 * gets dark by the speed of the hits, lamps and glass break, and wheels and the bumpers of the red car
 * come off. Where a tank has pressed one, it is lower. For the other cars there is wrecks.ts.
 */
import { Matrix4, Quaternion, Vector3 } from "three";
import { STILL, type CarPose } from "./carFleet";
import { ALL_SHAPES, RED_CAR, type CarShape } from "./carShapes";
import type { CarDamage } from "./crashDamage";
import { bodyHeading, fromBodyFrame, type Body } from "./flight";
import { WHOLE, type Harm } from "./menuCars";
import { BROKEN } from "./menuMaterial";
import type { Wreck } from "./pileup";
import { heightsLeft } from "./press";
import { GEARS, type Gear } from "./streetVehicles";
import type { Loose } from "./wrecks";
import { hazardLit } from "./wreck";

/** Hits of so many km/h together fold and blacken the sheet as much as it can be. */
const RUINED = 90;
/** From this speed (m/s, 30 km/h) a hit shatters the glass. */
const SHATTER = 30 / 3.6;
/** Height (m) of a bumper and of the glass, the latter as a share of the height of the vehicle. */
const BUMPER_HEIGHT = 0.4;
const PANES = 0.7;

/** A hit vehicle as it is drawn. */
export interface MenuWreck {
  readonly id: number;
  readonly variant: number;
  readonly paint: number;
  body: Body;
  /** From its own frame, with the ground at 0, into the world. */
  readonly place: Matrix4;
  readonly pose: CarPose;
  harm: Harm;
}

interface Item extends MenuWreck {
  readonly shape: CarShape;
  readonly gear: Gear;
  time: number;
}

type At = Pick<Loose, "x" | "y" | "z">;
const [middle, turn, size] = [new Vector3(), new Quaternion(), new Vector3(1, 1, 1)];

/** `onShatter` hears where the glass of a vehicle breaks. */
export function createMenuWrecks(onShatter: (at: At, body: Body, id: number) => void) {
  const items = new Map<number, Item>();

  function stand({ place }: Item, body: Body) {
    middle.set(...fromBodyFrame(body, 0, -body.halfHeight, 0));
    turn.set(body.qx, body.qy, body.qz, body.qw);
    place.compose(middle, turn, size);
  }
  function put(item: Item, { body, press }: Pick<Wreck, "body" | "press">) {
    item.body = body;
    stand(item, body);
    if (press) item.harm = { ...item.harm, left: heightsLeft(press) };
  }
  function at({ body }: Item, x: number, y: number, z: number): At {
    const [wx, wy, wz] = fromBodyFrame(body, x, y - body.halfHeight, z);
    return { x: wx, y: wy, z: wz };
  }
  /** Breaks something; true when it was whole before. */
  function breaks(item: Item, bit: number): boolean {
    const { broken } = item.harm;
    if ((broken & (1 << bit)) !== 0) return false;
    item.harm = { ...item.harm, broken: broken | (1 << bit) };
    return true;
  }

  return {
    has: (id: number) => items.has(id),
    /** All hit vehicles of these types as they are now. */
    all: (): Iterable<MenuWreck> => items.values(),
    sync(wrecks: readonly Wreck[]) {
      const now = new Set(wrecks.map(({ id }) => id));
      for (const id of items.keys()) if (!now.has(id)) items.delete(id);
      for (const wreck of wrecks) {
        const { id, variant, paint, body } = wreck;
        let item = items.get(id);
        if (!item) {
          item = {
            ...{ id, variant, paint, body, time: 0 },
            ...{ place: new Matrix4(), pose: { ...STILL }, harm: WHOLE },
            ...{ shape: ALL_SHAPES[variant] as CarShape, gear: GEARS[variant] as Gear },
          };
          items.set(id, item);
        }
        put(item, wreck);
      }
    },
    /** REQ-104: draws each one at the body that `bodyOf` gives for its own, until the next `sync`. */
    stand(bodyOf: (id: number, body: Body) => Body) {
      for (const item of items.values()) stand(item, bodyOf(item.id, item.body));
    },
    /** A hit at `speed` m/s: from SHATTER on its glass breaks. */
    dent(id: number, { speed }: { readonly speed: number }) {
      const item = items.get(id);
      if (!item || speed < SHATTER || !breaks(item, BROKEN.glass)) return;
      onShatter(at(item, 0, PANES * item.shape.height, 0), item.body, id);
    },
    /** Shows the damage, and returns what has come off since the last call. */
    wear(id: number, damage: CarDamage): Loose[] {
      const item = items.get(id);
      if (!item) return [];
      const { gear, variant } = item;
      const { halfLength, halfWidth } = item.body;
      item.harm = { ...item.harm, wear: Math.min(1, damage.wear / RUINED) };
      const heading = bodyHeading(item.body);
      const loose: Loose[] = [];
      for (let corner = 0; corner < 4; corner++) {
        const side = corner % 2 === 0 ? 1 : -1;
        const ahead = corner < 2;
        if (damage.lamps[corner] && breaks(item, BROKEN.lamp + corner)) {
          const end = (ahead ? 1 : -1) * (halfLength + 0.1);
          const spot = at(item, side * (halfWidth - 0.26), gear.wheel * 2, end);
          loose.push({ kind: "glass", ...spot, heading, length: 0 });
        }
        if (damage.wheels[corner] && breaks(item, BROKEN.wheel + corner)) {
          const axle = ahead ? gear.front : gear.rear;
          const spot = at(item, side * (halfWidth + 0.15), gear.wheel, axle);
          loose.push({ kind: "wheel", ...spot, heading, length: 2 * gear.wheel });
        }
      }
      damage.bumpers.forEach((bumper, end) => {
        // Those of the bus and the buggy are part of the body.
        if (variant !== RED_CAR || bumper !== "lost" || !breaks(item, BROKEN.bumper + end)) return;
        const spot = at(item, 0, BUMPER_HEIGHT, (end === 0 ? 1 : -1) * (halfLength + 0.1));
        loose.push({ kind: "bumper", ...spot, heading, length: 2 * halfWidth });
      });
      return loose;
    },
    /** As `update` of wrecks.ts: hazard lights, the wheels of those that roll, and the drivers. */
    update(seconds: number, waits: (id: number) => boolean, driver: (id: number) => number) {
      for (const item of items.values()) {
        const { id, body, pose, gear } = item;
        item.time += seconds;
        pose.left = pose.right = waits(id) && hazardLit(item.time) ? 1 : 0;
        pose.driver = driver(id);
        if (body.face !== "wheels") continue;
        const heading = bodyHeading(body);
        const ahead = body.vx * Math.sin(heading) + body.vz * Math.cos(heading);
        pose.turn += (ahead * seconds) / gear.wheel;
      }
    },
  };
}
