// SPDX-License-Identifier: GPL-3.0-or-later
import { ShapeUtils, Vector2 } from "three";
import { TRUNK_RADIUS, type Point } from "../game/collision";
import type { CarState } from "./physics";
import { CAR_LENGTH, CAR_WIDTH } from "./spec";

export type PointXZ = readonly [x: number, z: number];
export type CollisionRing = readonly PointXZ[];
export interface TrunkCircle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

type Bounds = { minX: number; minZ: number; maxX: number; maxZ: number };
type Footprint = { bounds: Bounds; triangles: CollisionRing[] };
type Obstacle = Footprint | (TrunkCircle & { bounds: Bounds });

export interface CarCollisionGrid {
  readonly cellSize: number;
  readonly cells: ReadonlyMap<string, readonly Obstacle[]>;
}

const halfWidth = CAR_WIDTH / 2;
const halfLength = CAR_LENGTH / 2;
const slop = 1e-6;
const epsilon = 1e-9;

function subtract(a: PointXZ, b: PointXZ): PointXZ {
  return [a[0] - b[0], a[1] - b[1]];
}

function dot(a: PointXZ, b: PointXZ): number {
  return a[0] * b[0] + a[1] * b[1];
}

function cross(a: PointXZ, b: PointXZ): number {
  return a[0] * b[1] - a[1] * b[0];
}

function* ringEdges(ring: CollisionRing): Generator<[PointXZ, PointXZ]> {
  const [first, ...rest] = ring;
  if (!first) return;
  let previous = first;
  for (const point of rest) {
    yield [previous, point];
    previous = point;
  }
  yield [previous, first];
}

function boundsOf(points: CollisionRing): Bounds {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return { minX, minZ, maxX, maxZ };
}

function encloses(outer: Bounds, inner: Bounds): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.maxX >= inner.maxX &&
    outer.minZ <= inner.minZ &&
    outer.maxZ >= inner.maxZ
  );
}

function contains(ring: CollisionRing, [x, z]: PointXZ): boolean {
  let inside = false;
  for (const [[ax, az], [bx, bz]] of ringEdges(ring)) {
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) {
      inside = !inside;
    }
  }
  return inside;
}

function triangulateRings(rings: readonly CollisionRing[]): Footprint[] {
  const shells: { ring: CollisionRing; bounds: Bounds; holes: CollisionRing[] }[] = [];
  let shell: (typeof shells)[number] | undefined;
  for (const input of rings) {
    const ring: PointXZ[] = [];
    let area = 0;
    for (const [a, b] of ringEdges(input)) {
      if (a[0] === b[0] && a[1] === b[1]) continue;
      ring.push(a);
      area += cross(a, b);
    }
    const [first] = ring;
    if (!first || Math.abs(area) <= epsilon) continue;
    const bounds = boundsOf(ring);
    // The packed data stores each CCW shell immediately before its CW holes.
    if (area < 0 && shell && encloses(shell.bounds, bounds) && contains(shell.ring, first)) {
      shell.holes.push(ring);
    } else {
      const footprint = { ring, bounds, holes: [] };
      shells.push(footprint);
      shell = area > 0 ? footprint : undefined;
    }
  }

  return shells.map(({ ring, bounds, holes }) => {
    const vertices = [ring, ...holes].flat();
    const vectors = (points: CollisionRing) => points.map(([x, z]) => new Vector2(x, z));
    // Earcut returns indices into the concatenated contour and hole vertices.
    const triangles = ShapeUtils.triangulateShape(vectors(ring), holes.map(vectors)).map(
      (indices) => indices.map((index) => vertices[index] as PointXZ),
    );
    return { bounds, triangles };
  });
}

function* cellKeys(bounds: Bounds, size: number): Generator<string> {
  const maxX = Math.floor(bounds.maxX / size);
  const maxZ = Math.floor(bounds.maxZ / size);
  for (let x = Math.floor(bounds.minX / size); x <= maxX; x++) {
    for (let z = Math.floor(bounds.minZ / size); z <= maxZ; z++) yield `${x},${z}`;
  }
}

/** Build once from world-space [x, z] rings and optional tree trunks. */
export function createCarCollisionGrid(
  rings: readonly CollisionRing[],
  trunks: readonly TrunkCircle[] = [],
  cellSize = 12,
): CarCollisionGrid {
  if (!Number.isFinite(cellSize) || cellSize <= 0)
    throw new RangeError("Invalid car collision cell size");
  const cells = new Map<string, Obstacle[]>();
  const obstacles: Obstacle[] = triangulateRings(rings);
  for (const trunk of trunks) {
    const { x, z, radius } = trunk;
    if (radius <= 0) continue;
    obstacles.push({
      ...trunk,
      bounds: boundsOf([
        [x - radius, z - radius],
        [x + radius, z + radius],
      ]),
    });
  }
  for (const obstacle of obstacles) {
    for (const key of cellKeys(obstacle.bounds, cellSize)) {
      let bucket = cells.get(key);
      if (!bucket) {
        bucket = [];
        cells.set(key, bucket);
      }
      bucket.push(obstacle);
    }
  }
  return { cells, cellSize };
}

/** The car grid of the world: the walker's footprint rings and trunk circles, one source of data. */
export function createWorldCarGrid(
  rings: readonly (readonly Point[])[],
  trunks: readonly Point[],
): CarCollisionGrid {
  return createCarCollisionGrid(
    rings.map((ring) => ring.map(({ x, z }): PointXZ => [x, z])),
    trunks.map(({ x, z }) => ({ x, z, radius: TRUNK_RADIUS })),
  );
}

function hull(points: PointXZ[]): CollisionRing {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function chain(sorted: PointXZ[]): PointXZ[] {
    const result: PointXZ[] = [];
    for (const p of sorted) {
      let last = result.at(-1);
      let before = result.at(-2);
      while (last && before && cross(subtract(last, before), subtract(p, last)) <= epsilon) {
        result.pop();
        last = before;
        before = result.at(-2);
      }
      result.push(p);
    }
    result.pop();
    return result;
  }
  return [...chain(points), ...chain(points.reverse())];
}

type Plane = { start: PointXZ; edge: PointXZ; inward: PointXZ };
type Interval = [number, number];

function polygonPlanes(ring: CollisionRing): Plane[] {
  return Array.from(ringEdges(ring), ([start, end]) => {
    const edge = subtract(end, start);
    const length = Math.hypot(...edge);
    return { start, edge, inward: [-edge[1] / length, edge[0] / length] };
  });
}

/** Clip an edge to the portion hidden by the interior of another convex piece. */
function hiddenInterval({ start, edge, inward }: Plane, other: Plane[]): Interval | undefined {
  let min = 0;
  let max = 1;
  for (const plane of other) {
    const offset = dot(subtract(start, plane.start), plane.inward);
    const slope = dot(edge, plane.inward);
    if (Math.abs(slope) < epsilon) {
      // Opposite coincident edges hide each other. Shared outer edges stay visible.
      if (offset < -epsilon || (offset <= epsilon && dot(inward, plane.inward) > 0)) return;
    } else if (slope > 0) {
      min = Math.max(min, -offset / slope);
    } else {
      max = Math.min(max, -offset / slope);
    }
    if (min >= max) return;
  }
  return [min, max];
}

function boundaryIntervals(edge: Plane, pieces: Plane[][], own: Plane[]): Interval[] {
  let exposed: Interval[] = [[0, 1]];
  for (const other of pieces) {
    if (other === own) continue;
    const hidden = hiddenInterval(edge, other);
    if (!hidden) continue;
    const [min, max] = hidden;
    exposed = exposed.flatMap(([a, b]): Interval[] => {
      if (max <= a || min >= b) return [[a, b]];
      const remaining: Interval[] = [];
      if (a < min) remaining.push([a, min]);
      if (max < b) remaining.push([max, b]);
      return remaining;
    });
  }
  return exposed;
}

function polygonTranslation(
  triangles: CollisionRing[],
  offsets: CollisionRing,
  centre: PointXZ,
): PointXZ | undefined {
  // The forbidden car-centre region is the union of each triangle expanded by the box.
  const pieces = triangles.map((triangle) =>
    polygonPlanes(
      hull(
        triangle.flatMap(([x, z]) =>
          offsets.map(([dx, dz]): PointXZ => [x - centre[0] + dx, z - centre[1] + dz]),
        ),
      ),
    ),
  );
  if (!pieces.some((piece) => piece.every(({ start, inward }) => dot(start, inward) < -epsilon))) {
    return;
  }
  // Internal triangle edges cannot be used to exit the union.
  let nearest: PointXZ | undefined;
  let distanceSquared = Infinity;
  for (const piece of pieces) {
    for (const edge of piece) {
      const projection = -dot(edge.start, edge.edge) / dot(edge.edge, edge.edge);
      for (const [min, max] of boundaryIntervals(edge, pieces, piece)) {
        const t = Math.max(min, Math.min(max, projection));
        const point: PointXZ = [edge.start[0] + t * edge.edge[0], edge.start[1] + t * edge.edge[1]];
        const squared = dot(point, point);
        if (squared < distanceSquared) {
          nearest = point;
          distanceSquared = squared;
        }
      }
    }
  }
  return nearest;
}

function circleTranslation(
  trunk: TrunkCircle,
  centre: PointXZ,
  right: PointXZ,
  forward: PointXZ,
): PointXZ | undefined {
  const offset = subtract([trunk.x, trunk.z], centre);
  const x = dot(offset, right);
  const z = dot(offset, forward);
  const dx = x - Math.max(-halfWidth, Math.min(halfWidth, x));
  const dz = z - Math.max(-halfLength, Math.min(halfLength, z));
  const distance = Math.hypot(dx, dz);
  if (distance >= trunk.radius) return;
  let local: PointXZ;
  if (distance > 0) {
    const scale = 1 - trunk.radius / distance;
    local = [dx * scale, dz * scale];
  } else if (halfWidth - Math.abs(x) < halfLength - Math.abs(z)) {
    local = [-(Math.sign(x) || 1) * (halfWidth - Math.abs(x) + trunk.radius), 0];
  } else {
    local = [0, -Math.sign(z) * (halfLength - Math.abs(z) + trunk.radius)];
  }
  return [local[0] * right[0] + local[1] * forward[0], local[0] * right[1] + local[1] * forward[1]];
}

function overlap(
  grid: CarCollisionGrid,
  car: CarState,
  observe?: (obstacle: SceneObstacle, incomingSpeedMps: number) => void,
): PointXZ | undefined {
  const right: PointXZ = [Math.cos(car.heading), -Math.sin(car.heading)];
  const forward: PointXZ = [Math.sin(car.heading), Math.cos(car.heading)];
  const centre: PointXZ = [car.x, car.z];
  const offsets: PointXZ[] = [-halfWidth, halfWidth].flatMap((x) =>
    [-halfLength, halfLength].map((z): PointXZ => [
      x * right[0] + z * forward[0],
      x * right[1] + z * forward[1],
    ]),
  );
  const bounds = boundsOf(offsets.map(([x, z]) => [x + car.x, z + car.z]));
  const candidates = new Set<Obstacle>();
  for (const key of cellKeys(bounds, grid.cellSize)) {
    for (const obstacle of grid.cells.get(key) ?? []) candidates.add(obstacle);
  }
  for (const obstacle of candidates) {
    const other = obstacle.bounds;
    if (
      bounds.maxX <= other.minX ||
      bounds.minX >= other.maxX ||
      bounds.maxZ <= other.minZ ||
      bounds.minZ >= other.maxZ
    )
      continue;
    const translation =
      "triangles" in obstacle
        ? polygonTranslation(obstacle.triangles, offsets, centre)
        : circleTranslation(obstacle, centre, right, forward);
    if (translation) {
      observe?.("triangles" in obstacle ? "wall" : "trunk", Math.abs(car.speed));
      return translation;
    }
  }
}

/** Resolve one fixed-step move. A free previous pose is the fallback when obstacles trap the box. */
export function resolveCarCollision(
  grid: CarCollisionGrid,
  previous: CarState,
  proposed: CarState,
  observe?: (obstacle: SceneObstacle, incomingSpeedMps: number) => void,
): CarState {
  let car = proposed;
  for (let remaining = 8; remaining >= 0; remaining--) {
    const translation = overlap(grid, car, observe);
    if (!translation) return car;
    if (remaining === 0) break;
    const distance = Math.hypot(...translation);
    const normal: PointXZ = [translation[0] / distance, translation[1] / distance];
    const alignment = dot(normal, [Math.sin(car.heading), Math.cos(car.heading)]);
    const intoWall = car.speed * alignment;
    // Speed is along the heading. At an oblique impact only stopping or reversing
    // can remove the inward component without adding a sideways velocity.
    const speed = intoWall < -3 ? -0.08 * car.speed : intoWall < -epsilon ? 0 : car.speed;
    car = {
      ...car,
      x: car.x + translation[0] + slop * normal[0],
      z: car.z + translation[1] + slop * normal[1],
      speed,
    };
  }
  observe?.("blocked", Math.abs(proposed.speed));
  return { ...previous, speed: 0 };
}
