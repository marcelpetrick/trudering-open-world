// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Whether the police car (REQ-051) has room at a place: a yes or no against walls, trees and
 * posts, and against other cars and people. The collision sweep of the player's car also finds
 * the way out of a wall and takes many times as long, so looking ahead uses this instead.
 */
import type { CarCollisionGrid } from "../car/collision";
import { CAR_LENGTH, CAR_WIDTH } from "../car/spec";
import { POLICE_VARIANT, heightOf } from "../cars/carShapes";
import { boxGap, type Box } from "../cars/collision";
import type { Pose } from "../npc/graph";

/** The box of the police car. */
export const HALF_LENGTH = CAR_LENGTH / 2;
export const HALF_WIDTH = CAR_WIDTH / 2;
/** How high a police car is, up to its roof (m). */
export const HEIGHT = heightOf(POLICE_VARIANT);

/**
 * How much farther out (m) the front of a vehicle is than that of the red car (REQ-058). The
 * ranges of the rules hold from the middle of the red car; a longer vehicle adds this.
 */
export function longerBy({ length }: { readonly length: number }): number {
  return Math.max(0, (length - CAR_LENGTH) / 2);
}

/** A person as a round body of this radius. */
const PERSON = 0.3;

export interface Solid extends Box {
  readonly speed: number;
  /** A round body: `halfLength` is its radius, and its heading does not matter. */
  readonly round?: true;
}

/** People as small round bodies that stand. */
export function peopleBoxes(people: readonly { readonly x: number; readonly z: number }[]) {
  return people.map(({ x, z }): Solid => ({
    x,
    z,
    heading: 0,
    speed: 0,
    halfLength: PERSON,
    halfWidth: PERSON,
    round: true,
  }));
}

/** The box with the ground that it covers in the next `seconds`, in front of it. */
export function swept(box: Solid, seconds: number): Solid {
  if (box.speed === 0) return box;
  const way = (box.speed * seconds) / 2;
  return {
    x: box.x + Math.sin(box.heading) * way,
    z: box.z + Math.cos(box.heading) * way,
    heading: box.heading,
    speed: box.speed,
    halfLength: box.halfLength + Math.abs(way),
    halfWidth: box.halfWidth,
  };
}

/** Half the length and the width of a body. */
interface Size {
  readonly long: number;
  readonly wide: number;
}
const CAR: Size = { long: HALF_LENGTH, wide: HALF_WIDTH };
const CAR_BOX = { halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH };

type Point = readonly [x: number, z: number];
type Obstacles = NonNullable<ReturnType<CarCollisionGrid["cells"]["get"]>>;
const NOTHING: Obstacles = [];

/** The cells of each grid by number: making the text key of a cell takes longer than the test. */
const numbered = new WeakMap<CarCollisionGrid, Map<number, Obstacles>>();

function cellOf(grid: CarCollisionGrid, column: number, row: number): Obstacles {
  const cells = numbered.get(grid) ?? new Map<number, Obstacles>();
  numbered.set(grid, cells);
  const key = column * 1e5 + row;
  let cell = cells.get(key);
  if (!cell) cells.set(key, (cell = grid.cells.get(`${column},${row}`) ?? NOTHING));
  return cell;
}

/** True when the line across (nx, nz) parts a triangle from a body `reach` metres around (x, z). */
function parts(
  triangle: readonly Point[],
  x: number,
  z: number,
  nx: number,
  nz: number,
  reach: number,
) {
  let least = Infinity;
  let most = -Infinity;
  for (const point of triangle) {
    const at = (point[0] - x) * nx + (point[1] - z) * nz;
    if (at < least) least = at;
    if (at > most) most = at;
  }
  return least >= reach || most <= -reach;
}

/** True when a round body at (dx, dz) from the middle of a turned box touches the box. */
function touchesRound(
  dx: number,
  dz: number,
  sin: number,
  cos: number,
  long: number,
  wide: number,
  radius: number,
): boolean {
  const along = Math.max(0, Math.abs(dx * sin + dz * cos) - long);
  const aside = Math.max(0, Math.abs(dx * cos - dz * sin) - wide);
  return along * along + aside * aside < radius * radius;
}

/** True when a body at a pose, else the car, keeps `margin` metres from walls, trees and posts. */
export function clearOfWalls(
  grid: CarCollisionGrid,
  pose: Pose,
  margin: number,
  size = CAR,
): boolean {
  const { x, z, heading } = pose;
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  const long = size.long + margin;
  const wide = size.wide + margin;
  const reachX = long * Math.abs(sin) + wide * Math.abs(cos);
  const reachZ = long * Math.abs(cos) + wide * Math.abs(sin);
  const { cellSize } = grid;
  const apart = (triangle: readonly Point[], nx: number, nz: number) => {
    const reach = long * Math.abs(sin * nx + cos * nz) + wide * Math.abs(cos * nx - sin * nz);
    return parts(triangle, x, z, nx, nz, reach);
  };
  const lastColumn = Math.floor((x + reachX) / cellSize);
  const lastRow = Math.floor((z + reachZ) / cellSize);
  for (let column = Math.floor((x - reachX) / cellSize); column <= lastColumn; column++) {
    for (let row = Math.floor((z - reachZ) / cellSize); row <= lastRow; row++) {
      for (const obstacle of cellOf(grid, column, row)) {
        const { minX, maxX, minZ, maxZ } = obstacle.bounds;
        if (minX >= x + reachX || maxX <= x - reachX) continue;
        if (minZ >= z + reachZ || maxZ <= z - reachZ) continue;
        if ("radius" in obstacle) {
          const { radius } = obstacle;
          if (touchesRound(obstacle.x - x, obstacle.z - z, sin, cos, long, wide, radius)) {
            return false;
          }
          continue;
        }
        for (const triangle of obstacle.triangles) {
          if (apart(triangle, sin, cos) || apart(triangle, cos, -sin)) continue;
          const [a, b, c] = triangle as [Point, Point, Point];
          if (apart(triangle, b[1] - a[1], a[0] - b[0])) continue;
          if (apart(triangle, c[1] - b[1], b[0] - c[0])) continue;
          if (apart(triangle, a[1] - c[1], c[0] - a[0])) continue;
          return false;
        }
      }
    }
  }
  return true;
}

/** The way (m) from the car at a pose to a body; below 0 when they touch, and lower the deeper. */
export function gapToBody(body: Solid, pose: Pose): number {
  if (!body.round) return boxGap({ ...pose, ...CAR_BOX }, body);
  const { x, z, heading } = pose;
  const [dx, dz] = [body.x - x, body.z - z];
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const along = Math.abs(dx * sin + dz * cos) - HALF_LENGTH;
  const aside = Math.abs(dx * cos - dz * sin) - HALF_WIDTH;
  const outside = Math.hypot(Math.max(0, along), Math.max(0, aside));
  return outside + Math.min(0, Math.max(along, aside)) - body.halfLength;
}

/** True when a body at a pose, else the car, keeps `margin` metres from every box. */
export function clearOfBoxes(
  boxes: readonly (Box & Pick<Solid, "round">)[],
  pose: Pose,
  margin: number,
  size = CAR,
): boolean {
  const { x, z, heading } = pose;
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  const long = size.long + margin;
  const wide = size.wide + margin;
  for (const box of boxes) {
    const dx = box.x - x;
    const dz = box.z - z;
    const reach = long + wide + box.halfLength + box.halfWidth;
    if (dx * dx + dz * dz >= reach * reach) continue;
    if (box.round) {
      if (touchesRound(dx, dz, sin, cos, long, wide, box.halfLength)) return false;
      continue;
    }
    const boxSin = Math.sin(box.heading);
    const boxCos = Math.cos(box.heading);
    const along = Math.abs(sin * boxSin + cos * boxCos);
    const across = Math.abs(sin * boxCos - cos * boxSin);
    const { halfLength, halfWidth } = box;
    // The four sides of both boxes: one of them parts the two, or they touch.
    if (Math.abs(dx * sin + dz * cos) >= long + halfLength * along + halfWidth * across) continue;
    if (Math.abs(dx * cos - dz * sin) >= wide + halfLength * across + halfWidth * along) continue;
    if (Math.abs(dx * boxSin + dz * boxCos) >= halfLength + long * along + wide * across) continue;
    if (Math.abs(dx * boxCos - dz * boxSin) >= halfWidth + long * across + wide * along) continue;
    return false;
  }
  return true;
}
