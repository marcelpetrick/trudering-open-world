// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The turret of the tank (REQ-058). The gun reaches 3.1 m over the bow, but it stops nothing and has
 * no collision shape. So the turret turns it aside before a house or a tree and back again behind
 * it. Where that is too slow or there is no room, the gun slides back into the turret: pointing
 * ahead and all the way back it is inside the box of the hull, which never enters a house. A shot
 * throws the gun back the same way (REQ-097). Pure.
 */
import { tallThings, type CarCollisionGrid, type TallThings } from "./collision";
import type { CarState } from "./physics";
import { tank } from "./spec";

/** From the middle of the tank to the muzzle, in m. */
export const GUN_REACH = 6.98;
/** The gun may slide back until its muzzle is at the bow. */
const BOW = tank.length / 2;

/** A box around the axis of the turret or the hull, in m: half its width, its rear and front end. */
interface Reach {
  readonly half: number;
  readonly rear: number;
  readonly front: number;
}
const HULL: Reach = { half: tank.width / 2, rear: -BOW, front: BOW };
/** The turret without the gun: smoke launchers, side boxes and the basket at the back. */
const TURRET: Reach = { half: 1.56, rear: -3, front: 2.25 };
const GUN: Reach = { half: 0.19, rear: 0, front: GUN_REACH };
/** The gun when it has slid all the way back. */
const SHORT_GUN: Reach = { ...GUN, front: BOW };
/** The turret turns early enough to keep this much air (m) around the gun. */
const AIR = 0.2;
const WIDE_GUN: Reach = { half: GUN.half + AIR, rear: 0, front: GUN_REACH + AIR };

/** It looks so far ahead on its way (s), in strides of at most STRIDE metres. */
const LOOK_SECONDS = 1.1;
const STRIDE = 1;
const TURN_STRIDES = 4;
/** Fastest turn in rad/s, and how it slows down towards its aim (1/s). */
const TURN_RATE = 1.5;
const TURN_EASE = 6;
/** The gun slides out again at this speed (m/s). */
const SLIDE_RATE = 2.5;
/** A shot throws the gun back by this much (m): it is out again after 0.14 s. */
const KICK = 0.35;
const DEGREE = Math.PI / 180;
/** The directions that it tries, relative to the hull: straight ahead first, all the way back last. */
const DIRECTIONS = Array.from({ length: 72 }, (_, index) => {
  const side = index % 2 === 0 ? -1 : 1;
  return side * Math.ceil(index / 2) * 5 * DEGREE + 0;
});
/** A tank that moved farther (m) between two frames was put there. */
const PUT_THERE = 5;

type Pose = Pick<CarState, "x" | "z" | "heading">;

/** The corners of all triangles in one row, each triangle with a circle around it. */
type Walls = Float64Array;
const SIZE = 9;

function wallsOf({ houses }: TallThings): Walls {
  const walls = new Float64Array(houses.length * SIZE);
  houses.forEach((triangle, index) => {
    const xs = triangle.map(([x]) => x);
    const zs = triangle.map(([, z]) => z);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const z = (Math.min(...zs) + Math.max(...zs)) / 2;
    const radius = Math.max(...triangle.map((corner) => Math.hypot(corner[0] - x, corner[1] - z)));
    walls.set([...triangle.flat(), x, z, radius], index * SIZE);
  });
  return walls;
}

/** The six numbers of the triangle in hand, seen from the box: to its left and ahead. */
const seen = new Float64Array(6);

/** True when a box that points along `heading` from x, z touches a house. It runs often: no lists. */
function touchesHouse(walls: Walls, { x, z }: Pose, heading: number, box: Reach): boolean {
  const { half, rear, front } = box;
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  const middle = (rear + front) / 2;
  const [centreX, centreZ] = [x + sin * middle, z + cos * middle];
  const reach = Math.hypot(half, (front - rear) / 2);
  for (let at = 0; at < walls.length; at += SIZE) {
    const away = reach + (walls[at + 8] as number);
    const dx = (walls[at + 6] as number) - centreX;
    const dz = (walls[at + 7] as number) - centreZ;
    if (dx * dx + dz * dz < away * away && triangleTouches(walls, at, x, z, sin, cos, box))
      return true;
  }
  return false;
}

function triangleTouches(
  walls: Walls,
  at: number,
  x: number,
  z: number,
  sin: number,
  cos: number,
  { half, rear, front }: Reach,
): boolean {
  let [left, right, behind, ahead] = [0, 0, 0, 0];
  for (let corner = 0; corner < 6; corner += 2) {
    const dx = (walls[at + corner] as number) - x;
    const dz = (walls[at + corner + 1] as number) - z;
    const u = dx * cos - dz * sin;
    const v = dx * sin + dz * cos;
    seen[corner] = u;
    seen[corner + 1] = v;
    left += Number(u >= half);
    right += Number(u <= -half);
    behind += Number(v <= rear);
    ahead += Number(v >= front);
  }
  if (left === 3 || right === 3 || behind === 3 || ahead === 3) return false;
  // Free when an edge of the triangle has the whole box on its outer side.
  for (let corner = 0; corner < 6; corner += 2) {
    const [au, av] = [seen[corner] as number, seen[corner + 1] as number];
    const nu = (seen[(corner + 3) % 6] as number) - av;
    const nv = au - (seen[(corner + 2) % 6] as number);
    const third = (corner + 4) % 6;
    const inner = Math.sign(
      ((seen[third] as number) - au) * nu + ((seen[third + 1] as number) - av) * nv,
    );
    const most = half * Math.abs(nu) + Math.max(rear * nv * inner, front * nv * inner);
    if (most <= inner * (au * nu + av * nv)) return false;
  }
  return true;
}

function touchesTree({ trees }: TallThings, { x, z }: Pose, heading: number, box: Reach) {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return trees.some((tree) => {
    const [dx, dz] = [tree.x - x, tree.z - z];
    const [u, v] = [dx * cos - dz * sin, dx * sin + dz * cos];
    const [outU, outV] = [Math.abs(u) - box.half, Math.max(box.rear - v, v - box.front)];
    return Math.hypot(Math.max(0, outU), Math.max(0, outV)) < tree.radius;
  });
}

/** Where the tank is now, half way and at the end of its way of the next moment, or at a house. */
function wayAhead(car: CarState, turnRate: number, walls: Walls): Pose[] {
  const metres = car.speed * LOOK_SECONDS;
  const strides = Math.max(Math.ceil(Math.abs(metres) / STRIDE), turnRate === 0 ? 0 : TURN_STRIDES);
  const way: Pose[] = [car];
  for (let stride = 1; stride <= strides; stride++) {
    const share = stride / strides;
    const turned = turnRate * LOOK_SECONDS * share;
    const middle = car.heading + turned / 2;
    const next = {
      x: car.x + Math.sin(middle) * metres * share,
      z: car.z + Math.cos(middle) * metres * share,
      heading: car.heading + turned,
    };
    if (touchesHouse(walls, next, next.heading, HULL)) break;
    way.push(next);
  }
  const [half, end] = [way[way.length >> 1] as Pose, way.at(-1) as Pose];
  return way.length < 3 ? way : [car, half, end];
}

/**
 * The best direction of the gun: close to straight ahead, and rather on the side where it is now.
 * It is free of houses and trees on the whole way; where there is none, only of houses, and at
 * least of the houses here and now.
 */
function bestAngle(way: readonly Pose[], walls: Walls, things: TallThings, now: number): number {
  const freeAt = (pose: Pose, angle: number) =>
    !touchesHouse(walls, pose, pose.heading + angle, WIDE_GUN) &&
    !touchesHouse(walls, pose, pose.heading + angle, TURRET);
  const noTree = (pose: Pose, angle: number) =>
    !touchesTree(things, pose, pose.heading + angle, WIDE_GUN);
  let clear: number | undefined;
  let here: number | undefined;
  const cost = (angle: number) => Math.abs(angle) + Math.abs(angle - now) / 2;
  const tried = now === 0 ? DIRECTIONS : DIRECTIONS.toSorted((a, b) => cost(a) - cost(b));
  for (const angle of tried) {
    if (!freeAt(way[0] as Pose, angle)) continue;
    here ??= angle;
    if (!way.slice(1).every((pose) => freeAt(pose, angle))) continue;
    if (way.every((pose) => noTree(pose, angle))) return angle;
    clear ??= angle;
  }
  return clear ?? here ?? 0;
}

export interface Turret {
  /** Direction of the gun relative to the hull in radians; positive is to the left. */
  readonly angle: number;
  /** How far (m) the gun has slid back into the turret. */
  readonly back: number;
  /** Moves it on by `dt` seconds for the tank at this pose. */
  aim(car: CarState, grid: CarCollisionGrid, dt: number): void;
  /** The gun jumps back, but never farther than to the bow. Unused until the paint shots (REQ-097). */
  kick(): void;
}

export function createTurret(): Turret {
  let angle = 0;
  let reach = GUN_REACH;
  let last: Pose | undefined;

  /** How far (m) the gun can reach out in this direction. */
  function roomFor(walls: Walls, pose: Pose, heading: number): number {
    if (!touchesHouse(walls, pose, heading, GUN)) return GUN_REACH;
    let [free, blocked] = [0, GUN_REACH];
    while (blocked - free > 0.01) {
      const front = (free + blocked) / 2;
      if (touchesHouse(walls, pose, heading, { ...GUN, front })) blocked = front;
      else free = front;
    }
    return free;
  }

  return {
    get angle() {
      return angle;
    },
    get back() {
      return GUN_REACH - reach;
    },
    aim(car, grid, dt) {
      const placed = !last || Math.hypot(car.x - last.x, car.z - last.z) > PUT_THERE;
      const turned = last && !placed ? car.heading - last.heading : 0;
      last = car;
      const look = GUN_REACH + AIR + Math.abs(car.speed) * LOOK_SECONDS;
      const things = tallThings(grid, car.x, car.z, look);
      const walls = wallsOf(things);
      const turnRate = dt > 0 ? Math.atan2(Math.sin(turned), Math.cos(turned)) / dt : 0;
      const target = bestAngle(wayAhead(car, turnRate, walls), walls, things, angle);

      /** The turret is out of every house, and the gun with its muzzle at the bow too. */
      const fits = (aside: number) =>
        !touchesHouse(walls, car, car.heading + aside, TURRET) &&
        !touchesHouse(walls, car, car.heading + aside, SHORT_GUN);
      const most = TURN_RATE * dt;
      const ease = (target - angle) * Math.min(1, TURN_EASE * dt);
      const next = placed ? target : angle + Math.max(-most, Math.min(most, ease));
      if (fits(next)) angle = next;
      // The hull carried it into a corner: back towards the bow, where it always fits.
      while (angle !== 0 && !fits(angle))
        angle -= Math.sign(angle) * Math.min(Math.abs(angle), DEGREE);
      const room = roomFor(walls, car, car.heading + angle);
      reach = Math.min(room, placed ? GUN_REACH : reach + SLIDE_RATE * dt);
    },
    kick() {
      // Beside a house the gun may be back a little farther already: it does not jump out.
      reach = Math.min(reach, Math.max(BOW, reach - KICK));
    },
  };
}
