// SPDX-License-Identifier: GPL-3.0-or-later
import { ShapeUtils, Vector2 } from "three";
import { TRUNK_RADIUS, type Point } from "../game/collision";
import { CAR_STEP_SECONDS, type CarState } from "./physics";
import { redHatchback, type VehicleSpec } from "./spec";

export type PointXZ = readonly [x: number, z: number];
export type CollisionRing = readonly PointXZ[];
export interface TrunkCircle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}
/** What lets a car pass an obstacle (REQ-067). */
export interface Passing {
  /** Height (m) above the ground from which a car in the air passes over it; without it, never. */
  readonly top?: number;
  /** True where a car that moves by dx, dz drives over it, as over a ramp from its low end. */
  readonly open?: (x: number, z: number, dx: number, dz: number) => boolean;
}
interface Footprint extends Passing {
  bounds: Bounds;
  triangles: CollisionRing[];
  rings: CollisionRing[];
  kind?: "fence" | "parked";
}
type Obstacle = Footprint | (TrunkCircle & Passing & { bounds: Bounds; kind?: "post" });

/** What the collision test needs to know of a vehicle. */
export type VehicleBody = Pick<VehicleSpec, "length" | "width" | "crushes">;

export interface CarCollisionGrid {
  readonly cellSize: number;
  readonly cells: ReadonlyMap<string, readonly Obstacle[]>;
}

/**
 * What a crushing vehicle rolls over at any speed (REQ-058). Everything else gives way by the
 * rules of REQ-059 (src/street/breakables.ts), or holds.
 */
export type CrushKind = "post" | "parked";

const kindOf = (obstacle: Obstacle) =>
  obstacle.kind ?? ("triangles" in obstacle ? "building" : "tree");
const crushable = ({ kind }: Obstacle) => kind === "post" || kind === "parked";

/** The vehicle that collideCar moves; it sets these before it uses them. */
let halfWidth = 0;
let halfLength = 0;
/** It rolls over posts and parked cars, so they do not stop it. */
let crushes = false;
/** The one obstacle that this move leaves out. */
let skipped: object | undefined;
/** Where the move begins, its way, and the height above the ground at its end (REQ-067). */
let fromX = 0;
let fromZ = 0;
let wayX = 0;
let wayZ = 0;
let above = 0;

function setVehicle(spec: VehicleBody, from: CarState, to: CarState, without?: object) {
  fromX = from.x;
  fromZ = from.z;
  wayX = to.x - from.x;
  wayZ = to.z - from.z;
  above = to.flight?.above ?? 0;
  halfWidth = spec.width / 2;
  halfLength = spec.length / 2;
  crushes = spec.crushes;
  skipped = without;
}

/** Solid for this vehicle at its height, wherever it comes from. */
const solid = (obstacle: Obstacle) =>
  obstacle !== skipped &&
  !(crushes && crushable(obstacle)) &&
  !(obstacle.top !== undefined && above > obstacle.top);
const blocks = (obstacle: Obstacle) =>
  solid(obstacle) && !obstacle.open?.(fromX, fromZ, wayX, wayZ);
/** Largest distance (m) of a box point from the car centre. */
let cornerReach = 0;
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

/** Free space (m) between two rectangles along the axis with more of it; below 0 they overlap. */
function spaceBetween(a: Bounds, b: Bounds): number {
  return Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minZ - b.maxZ, b.minZ - a.maxZ);
}

function encloses(outer: Bounds, inner: Bounds): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.maxX >= inner.maxX &&
    outer.minZ <= inner.minZ &&
    outer.maxZ >= inner.maxZ
  );
}

/** 1 inside, -1 outside, 0 on the boundary of the ring (the ray test alone is unreliable there). */
function locate(ring: CollisionRing, [x, z]: PointXZ): -1 | 0 | 1 {
  let inside = false;
  for (const [[ax, az], [bx, bz]] of ringEdges(ring)) {
    const length = Math.hypot(bx - ax, bz - az);
    const along = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / length;
    const offset = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / length;
    if (Math.abs(offset) <= epsilon && along >= -epsilon && along <= length + epsilon) return 0;
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) {
      inside = !inside;
    }
  }
  return inside ? 1 : -1;
}

/** A ring is within a shell when its first vertex off the shell boundary is inside. */
function within(shell: CollisionRing, ring: CollisionRing): boolean {
  return ring.map((point) => locate(shell, point)).find((side) => side !== 0) === 1;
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
    if (area < 0 && shell && encloses(shell.bounds, bounds) && within(shell.ring, ring)) {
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
    return { bounds, triangles, rings: [ring, ...holes] };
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
  kind?: "fence" | "post" | "parked",
  passing: Passing = {},
): CarCollisionGrid {
  if (!Number.isFinite(cellSize) || cellSize <= 0)
    throw new RangeError("Invalid car collision cell size");
  const cells = new Map<string, Obstacle[]>();
  const obstacles: Obstacle[] = triangulateRings(rings).map((part) =>
    kind === "fence" || kind === "parked" ? { ...part, ...passing, kind } : part,
  );
  for (const trunk of trunks) {
    const { x, z, radius } = trunk;
    if (radius <= 0) continue;
    obstacles.push({
      ...trunk,
      ...passing,
      ...(kind === "post" && { kind }),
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

/** Adds circles of breakable posts (REQ-041) to a grid, as a new grid. */
export function withPosts(grid: CarCollisionGrid, posts: readonly TrunkCircle[]): CarCollisionGrid {
  const cells = new Map(grid.cells);
  for (const [key, items] of createCarCollisionGrid([], posts, grid.cellSize, "post").cells) {
    cells.set(key, [...(cells.get(key) ?? []), ...items]);
  }
  return { ...grid, cells };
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

interface Plane {
  start: PointXZ;
  edge: PointXZ;
  inward: PointXZ;
}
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

/** The way out of a footprint, or undefined when the box is not in it. */
function polygonTranslation(
  triangles: CollisionRing[],
  offsets: CollisionRing,
  centre: PointXZ,
  box: Bounds,
): (() => PointXZ) | undefined {
  // The forbidden car-centre region is the union of each triangle expanded by the box.
  const expand = (triangle: CollisionRing) =>
    polygonPlanes(
      hull(
        triangle.flatMap(([x, z]) =>
          offsets.map(([dx, dz]): PointXZ => [x - centre[0] + dx, z - centre[1] + dz]),
        ),
      ),
    );
  // The hulls are slow, so only the triangles that the box can touch get one here (REQ-073).
  const inside = triangles.some(
    (triangle) =>
      spaceBetween(boundsOf(triangle), box) <= 0 &&
      expand(triangle).every(({ start, inward }) => dot(start, inward) < -epsilon),
  );
  // The way out is slow, and most callers only ask whether there is a hit (REQ-073).
  return inside ? () => wayOut(triangles.map(expand)) : undefined;
}

/** The nearest point on the outline of the union of convex pieces, from the origin inside it. */
function wayOut(pieces: Plane[][]): PointXZ {
  // Every union has an outline. Without one this short push would end as a trapped box.
  let nearest: PointXZ = [0, slop];
  let distanceSquared = Infinity;
  for (const piece of pieces) {
    for (const edge of piece) {
      const pointAt = (t: number): PointXZ => [
        edge.start[0] + t * edge.edge[0],
        edge.start[1] + t * edge.edge[1],
      ];
      const projection = -dot(edge.start, edge.edge) / dot(edge.edge, edge.edge);
      // No part of this edge is nearer than its nearest point, hidden or not.
      const best = pointAt(Math.max(0, Math.min(1, projection)));
      if (dot(best, best) > distanceSquared + epsilon) continue;
      // Internal triangle edges cannot be used to exit the union.
      for (const [min, max] of boundaryIntervals(edge, pieces, piece)) {
        const point = pointAt(Math.max(min, Math.min(max, projection)));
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
): (() => PointXZ) | undefined {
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
  return () => [
    local[0] * right[0] + local[1] * forward[0],
    local[0] * right[1] + local[1] * forward[1],
  ];
}

interface Overlap {
  /** Works out the shortest move that frees the box. */
  readonly translation: () => PointXZ;
  readonly obstacle: Obstacle;
}

/** The four box corners relative to the car centre, in order around the box. */
function cornerOffsets(heading: number): PointXZ[] {
  const right: PointXZ = [Math.cos(heading), -Math.sin(heading)];
  const forward: PointXZ = [Math.sin(heading), Math.cos(heading)];
  return (
    [
      [-halfWidth, -halfLength],
      [halfWidth, -halfLength],
      [halfWidth, halfLength],
      [-halfWidth, halfLength],
    ] as const
  ).map(([x, z]): PointXZ => [x * right[0] + z * forward[0], x * right[1] + z * forward[1]]);
}

function corners(car: CarState): PointXZ[] {
  return cornerOffsets(car.heading).map(([x, z]): PointXZ => [car.x + x, car.z + z]);
}

/** The first thing in the way of the box; `matters` leaves out what does not count. */
function overlap(
  grid: CarCollisionGrid,
  car: CarState,
  matters: (obstacle: Obstacle) => boolean = blocks,
): Overlap | undefined {
  const right: PointXZ = [Math.cos(car.heading), -Math.sin(car.heading)];
  const forward: PointXZ = [Math.sin(car.heading), Math.cos(car.heading)];
  const centre: PointXZ = [car.x, car.z];
  const offsets = cornerOffsets(car.heading);
  const bounds = boundsOf(offsets.map(([x, z]) => [x + car.x, z + car.z]));
  const candidates = new Set<Obstacle>();
  for (const key of cellKeys(bounds, grid.cellSize)) {
    for (const obstacle of grid.cells.get(key) ?? []) {
      if (matters(obstacle)) candidates.add(obstacle);
    }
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
        ? polygonTranslation(obstacle.triangles, offsets, centre, bounds)
        : circleTranslation(obstacle, centre, right, forward);
    if (translation) return { translation, obstacle };
  }
}

/** REQ-041: the share of its speed a car keeps when it hits a post. */
export const POST_KEEP = 0.6;

export type CrashKind = "tree" | "building" | "car" | "fence" | "post" | "kerb" | "ground";

/** One contact of the car with an obstacle; the traffic module reports car hits in this form. */
export interface CrashContact {
  readonly kind: CrashKind;
  /** World [x, z] where the car touches the obstacle. */
  readonly point: PointXZ;
  /** Unit [x, z] that points from the obstacle towards the car. */
  readonly normal: PointXZ;
  /** Speed into the obstacle along the normal before the contact, in m/s (0 or more). */
  readonly impactSpeed: number;
  /** Speed along the contacted surface on a glancing pass, in m/s. */
  readonly slideSpeed?: number;
}

/** The obstacle object identifies the same surface across ticks without leaking into crash events. */
export type CollisionResult =
  | { readonly car: CarState; readonly contact?: undefined; readonly obstacle?: undefined }
  | { readonly car: CarState; readonly contact: CrashContact; readonly obstacle: object };

/**
 * Longest move of any box corner between two tested poses, in m. It is below the usual trunk
 * radius (0.25 m). At 200 km/h a straight step is split into four samples.
 */
const MAX_SUBSTEP = 0.24;
/** Refines the first overlap to within about one micrometre of the entry point. */
const ENTRY_REFINEMENTS = 18;
/**
 * Corners within this distance (m) of the deepest one count as the touching face. At the entry
 * pose only the leading corner touches, unless the face meets the obstacle within about 0.16°.
 */
const FACE_TOLERANCE = 0.005;
/**
 * Shortest sweep advance (m of box motion) near an obstacle. A feature that enters and leaves
 * the box within one such advance is missed; it reaches less than this deep.
 */
const MIN_ADVANCE = 0.001;
/**
 * A box this close (m) to an obstacle at the start of a tick rests against it (a push-out
 * leaves 1 µm). Its move is resolved from fixed samples, so a pushing car stays in place.
 */
const RESTING_GAP = 1e-5;
/** Room (m) for rounding when far pieces are left out; far more than RESTING_GAP. */
const REACH_ROOM = 0.01;
/** Most clearance advances in one tick; after them the sweep tests fixed samples. */
const MAX_ADVANCES = 64;

/** Snap the car's support point to a real outline, including the walls around courtyards. */
function nearestBoundary(point: PointXZ, rings: CollisionRing[]): PointXZ {
  let nearest = point;
  let distance = Infinity;
  for (const ring of rings) {
    for (const [start, end] of ringEdges(ring)) {
      const edge = subtract(end, start);
      const t = Math.max(0, Math.min(1, dot(subtract(point, start), edge) / dot(edge, edge)));
      const candidate: PointXZ = [start[0] + t * edge[0], start[1] + t * edge[1]];
      const offset = subtract(candidate, point);
      const squared = dot(offset, offset);
      if (squared < distance) {
        nearest = candidate;
        distance = squared;
      }
    }
  }
  return nearest;
}

/** The touching point of the box: the corner deepest along -normal, or the face between two. */
function contactPoint(car: CarState, normal: PointXZ, obstacle: Obstacle): PointXZ {
  if (!("triangles" in obstacle)) {
    return [obstacle.x + normal[0] * obstacle.radius, obstacle.z + normal[1] * obstacle.radius];
  }
  const box = corners(car);
  const depth = (corner: PointXZ) => -dot(corner, normal);
  const deepest = Math.max(...box.map(depth));
  const face = box.filter((corner) => depth(corner) >= deepest - FACE_TOLERANCE);
  return nearestBoundary(
    [
      face.reduce((sum, [x]) => sum + x, 0) / face.length,
      face.reduce((sum, [, z]) => sum + z, 0) / face.length,
    ],
    obstacle.rings,
  );
}

/** Push one pose out of the obstacles; no car when they trap the box. */
function pushOut(
  grid: CarCollisionGrid,
  proposed: CarState,
  initial: Overlap,
  yawRate: number,
  slipAngle: number,
): { car?: CarState | undefined; contact: CrashContact } {
  let car = proposed;
  let contact: CrashContact | undefined;
  let found: Overlap | undefined = initial;
  let remaining = 8;
  do {
    const { obstacle } = found;
    const translation = found.translation();
    const distance = Math.hypot(...translation);
    const normal: PointXZ = [translation[0] / distance, translation[1] / distance];
    car = {
      ...car,
      x: car.x + translation[0] + slop * normal[0],
      z: car.z + translation[1] + slop * normal[1],
    };
    const point = contactPoint(car, normal, obstacle);
    // The speed and the slip angle belong to the car centre, so the turn goes around it.
    const offsetX = point[0] - car.x;
    const offsetZ = point[1] - car.z;
    const travelHeading = car.heading - slipAngle;
    const velocity: PointXZ = [
      car.speed * Math.sin(travelHeading) + yawRate * offsetZ,
      car.speed * Math.cos(travelHeading) - yawRate * offsetX,
    ];
    const intoWall = dot(normal, velocity);
    const alongWall = Math.abs(cross(normal, velocity));
    // Speed is along the heading. At an oblique impact only stopping or reversing
    // can remove the inward component without adding a sideways velocity.
    const known = kindOf(obstacle);
    // A parked car is as hard as a wall; the crash point tells which one it was (REQ-051).
    const kind = known === "parked" ? "building" : known;
    const sliding =
      (kind === "building" || kind === "fence") &&
      alongWall > 1 &&
      intoWall < 0 &&
      -intoWall < alongWall * 0.35;
    const speed = sliding
      ? car.speed * 0.98
      : kind === "post" && intoWall < -epsilon
        ? car.speed * POST_KEEP
        : intoWall < -3
          ? -0.08 * car.speed
          : intoWall < -epsilon
            ? 0
            : car.speed;
    car = { ...car, speed };
    contact ??= {
      kind,
      ...(sliding && { slideSpeed: alongWall }),
      point,
      normal,
      impactSpeed: Math.max(0, -intoWall),
    };
    found = overlap(grid, car);
  } while (--remaining > 0 && found);
  return { car: found ? undefined : car, contact };
}

/** A convex part of an obstacle for the clearance test: a footprint triangle or a trunk. */
type Piece = CollisionRing | TrunkCircle;

/** The trunks and footprint triangles near the straight path of the car centre. */
function nearbyPieces(grid: CarCollisionGrid, from: CarState, to: CarState): Piece[] {
  const reach = boundsOf([
    [from.x, from.z],
    [to.x, to.z],
  ]);
  const bounds = {
    minX: reach.minX - cornerReach,
    minZ: reach.minZ - cornerReach,
    maxX: reach.maxX + cornerReach,
    maxZ: reach.maxZ + cornerReach,
  };
  const obstacles = new Set<Obstacle>();
  for (const key of cellKeys(bounds, grid.cellSize)) {
    for (const obstacle of grid.cells.get(key) ?? []) {
      if (blocks(obstacle)) obstacles.add(obstacle);
    }
  }
  return [...obstacles].flatMap((obstacle): Piece[] =>
    "triangles" in obstacle ? obstacle.triangles : [obstacle],
  );
}

function closestOnSegment(point: PointXZ, start: PointXZ, end: PointXZ): PointXZ {
  const edge = subtract(end, start);
  // A zero-length edge (a repeated vertex) gives NaN, which gap() skips; its point is a vertex
  // of the neighbouring edges too.
  const share = dot(subtract(point, start), edge) / dot(edge, edge);
  const t = Math.max(0, Math.min(1, share));
  return [start[0] + t * edge[0], start[1] + t * edge[1]];
}

/** The houses, as triangles, and the trees around a point: what is as high as the gun of the tank. */
export interface TallThings {
  readonly houses: readonly CollisionRing[];
  readonly trees: readonly TrunkCircle[];
}

/** Every tall thing of the grid that reaches into the square of `reach` metres around x, z. */
export function tallThings(
  grid: CarCollisionGrid,
  x: number,
  z: number,
  reach: number,
): TallThings {
  const area = { minX: x - reach, minZ: z - reach, maxX: x + reach, maxZ: z + reach };
  const found = new Set<Obstacle>();
  for (const key of cellKeys(area, grid.cellSize)) {
    for (const obstacle of grid.cells.get(key) ?? []) {
      const { minX, minZ, maxX, maxZ } = obstacle.bounds;
      if (obstacle.kind !== undefined) continue;
      if (minX < area.maxX && maxX > area.minX && minZ < area.maxZ && maxZ > area.minZ)
        found.add(obstacle);
    }
  }
  const all = [...found];
  return {
    houses: all.flatMap((obstacle) => ("triangles" in obstacle ? obstacle.triangles : [])),
    // Bins are circles too, but thinner or thicker than a trunk.
    trees: all.filter(
      (obstacle): obstacle is Extract<Obstacle, TrunkCircle> =>
        "radius" in obstacle && obstacle.radius === TRUNK_RADIUS,
    ),
  };
}

/** True when an edge normal of either convex ring strictly separates the two rings. */
function separated(a: CollisionRing, b: CollisionRing): boolean {
  return [a, b].some((ring) =>
    Array.from(ringEdges(ring)).some(([start, end]) => {
      const axis: PointXZ = [end[1] - start[1], start[0] - end[0]];
      const onA = a.map((point) => dot(point, axis));
      const onB = b.map((point) => dot(point, axis));
      return Math.max(...onA) < Math.min(...onB) || Math.max(...onB) < Math.min(...onA);
    }),
  );
}

/**
 * Distance from the box to a piece, and the unit direction from the piece to the box. A
 * triangle that touches the box is at distance 0. The box is free, so no trunk centre is in it.
 */
function gap(box: CollisionRing, piece: Piece): { distance: number; normal: PointXZ } {
  if ("radius" in piece) {
    const centre: PointXZ = [piece.x, piece.z];
    const [first, second, third] = box as [PointXZ, PointXZ, PointXZ];
    const across = subtract(second, first);
    const along = subtract(third, second);
    const local = subtract(centre, first);
    const u = Math.max(0, Math.min(1, dot(local, across) / dot(across, across)));
    const v = Math.max(0, Math.min(1, dot(local, along) / dot(along, along)));
    const offset = subtract(
      [first[0] + u * across[0] + v * along[0], first[1] + u * across[1] + v * along[1]],
      centre,
    );
    const distance = Math.hypot(...offset);
    return {
      distance: distance - piece.radius,
      normal: [offset[0] / distance, offset[1] / distance],
    };
  }
  if (!separated(box, piece)) return { distance: 0, normal: [0, 0] };
  // Two separate convex polygons are closest at a vertex of one and an edge of the other.
  let best = { distance: Infinity, normal: [0, 0] as PointXZ };
  const consider = (from: PointXZ, to: PointXZ) => {
    const offset = subtract(to, from);
    const distance = Math.hypot(...offset);
    if (distance < best.distance) {
      best = { distance, normal: [offset[0] / distance, offset[1] / distance] };
    }
  };
  for (const corner of box) {
    for (const [a, b] of ringEdges(piece)) consider(closestOnSegment(corner, a, b), corner);
  }
  for (const vertex of piece) {
    for (const [a, b] of ringEdges(box)) consider(vertex, closestOnSegment(vertex, a, b));
  }
  return best;
}

const boundsOfPiece = (piece: Piece): Bounds =>
  "radius" in piece
    ? {
        minX: piece.x - piece.radius,
        minZ: piece.z - piece.radius,
        maxX: piece.x + piece.radius,
        maxZ: piece.z + piece.radius,
      }
    : boundsOf(piece);

interface Motion {
  /** Movement of the car centre and change of heading over the whole tick. */
  readonly shift: PointXZ;
  readonly turn: number;
  /** Longest path of any box point over the tick, in m. */
  readonly travel: number;
}

/**
 * The share of the tick the box can move from this pose without touching any piece. Along the
 * direction to the nearest point of a piece, no box point closes faster than the centre does
 * plus the turn times the corner reach.
 */
function clearShare(pieces: readonly Piece[], car: CarState, motion: Motion): number {
  const box = corners(car);
  let share = Infinity;
  for (const piece of pieces) {
    const { distance, normal } = gap(box, piece);
    if (distance <= 0) return 0;
    const closing = -dot(motion.shift, normal) + Math.abs(motion.turn) * cornerReach;
    if (closing > 0) share = Math.min(share, distance / closing);
  }
  return share;
}

/** The first overlapping pose of a sweep, after the free share low of the tick. */
interface Entry {
  readonly low: number;
  readonly high: number;
  readonly found: Overlap;
  /** The pose at low is free, so the entry lies between low and high. */
  readonly refine: boolean;
}

/** Test poses at most MAX_SUBSTEP apart from the share start of the tick to its end. */
function sampleFrom(
  grid: CarCollisionGrid,
  poseAt: (share: number) => CarState,
  start: number,
  travel: number,
  startFree: boolean,
): Entry | undefined {
  const steps = Math.max(1, Math.ceil(((1 - start) * travel) / MAX_SUBSTEP));
  let low = start;
  for (let step = 1; step <= steps; step++) {
    const high = step === steps ? 1 : start + ((1 - start) * step) / steps;
    const found = overlap(grid, poseAt(high));
    if (found) return { low, high, found, refine: steps > 1 && (startFree || step > 1) };
    low = high;
  }
}

/**
 * Sweep the box along the tick. From a free pose it advances by the clearance to the nearby
 * pieces, so a corner that touches an obstacle only between two fixed samples still hits it.
 */
function sweep(
  grid: CarCollisionGrid,
  previous: CarState,
  proposed: CarState,
  poseAt: (share: number) => CarState,
  motion: Motion,
): Entry | undefined {
  if (motion.travel === 0) {
    const found = overlap(grid, proposed);
    return found && { low: 0, high: 1, found, refine: false };
  }
  const start = corners(previous);
  // No box point moves farther than `travel` in the tick. A piece that is farther away than the
  // whole move from every pose on the way never shortens a step, so it is left out (REQ-073).
  const box = boundsOf(start);
  const reach = 2 * motion.travel + REACH_ROOM;
  const pieces = nearbyPieces(grid, previous, proposed).filter(
    (piece) => spaceBetween(boundsOfPiece(piece), box) <= reach,
  );
  if (pieces.some((piece) => gap(start, piece).distance <= RESTING_GAP)) {
    return sampleFrom(grid, poseAt, 0, motion.travel, !overlap(grid, previous));
  }
  let low = 0;
  for (let advance = 0; advance < MAX_ADVANCES; advance++) {
    const share = Math.max(clearShare(pieces, poseAt(low), motion), MIN_ADVANCE / motion.travel);
    const high = Math.min(1, low + share);
    const found = overlap(grid, poseAt(high));
    if (found) return { low, high, found, refine: true };
    if (high === 1) return;
    low = high;
  }
  return sampleFrom(grid, poseAt, low, motion.travel, true);
}

/**
 * The vehicle at a pose where it is trapped. It loses its turn too: with it the next step would
 * run into the same wall whatever the player does, and a tank would never get out (REQ-058).
 */
function halted(car: CarState): CarState {
  const still = { ...car, speed: 0, steerAngle: 0 };
  delete still.tyres;
  return still;
}

/**
 * Resolve one fixed-step move and report its first contact. A free previous pose is the
 * fallback when obstacles trap the box. The contact uses the pose and the speed at the entry.
 * The move passes through the obstacle `without`, as if it were not there.
 */
export function collideCar(
  grid: CarCollisionGrid,
  previous: CarState,
  proposed: CarState,
  observe?: (obstacle: SceneObstacle, incomingSpeedMps: number) => void,
  slipAngle = 0,
  spec: VehicleBody = redHatchback,
  without?: object,
): CollisionResult {
  setVehicle(spec, previous, proposed, without);
  cornerReach = Math.hypot(halfWidth, halfLength);
  const shift: PointXZ = [proposed.x - previous.x, proposed.z - previous.z];
  const turn = proposed.heading - previous.heading;
  const motion: Motion = {
    shift,
    turn,
    travel: Math.hypot(...shift) + Math.abs(turn) * cornerReach,
  };
  const poseAt = (share: number): CarState =>
    share === 1
      ? proposed
      : {
          ...proposed,
          x: previous.x + shift[0] * share,
          z: previous.z + shift[1] * share,
          heading: previous.heading + turn * share,
          speed: previous.speed + (proposed.speed - previous.speed) * share,
        };
  const entry = sweep(grid, previous, proposed, poseAt, motion);
  if (!entry) return { car: proposed };
  let { low, high, found } = entry;
  let pose = poseAt(high);
  let free = low === 0 ? previous : poseAt(low);
  if (entry.refine) {
    // Find the entry so the normal describes the impact instead of the nearest way out farther in.
    for (let i = 0; i < ENTRY_REFINEMENTS; i++) {
      const mid = (low + high) / 2;
      const candidate = poseAt(mid);
      const hit = overlap(grid, candidate);
      if (hit) {
        high = mid;
        pose = candidate;
        found = hit;
      } else {
        low = mid;
        free = candidate;
      }
    }
  }
  const { car, contact } = pushOut(grid, pose, found, turn / CAR_STEP_SECONDS, slipAngle);
  // Scene tests record each contact; a trapped box that falls back to the free pose is blocked.
  observe?.("triangles" in found.obstacle ? "wall" : "trunk", Math.abs(pose.speed));
  if (!car) observe?.("blocked", Math.abs(proposed.speed));
  return { car: car ?? halted(free), contact, obstacle: found.obstacle };
}

/**
 * True when the vehicle at this pose touches something that stops it. `gives` tells what breaks
 * under it all the same (gives of src/street/breakables.ts).
 */
export function isBlocked(
  grid: CarCollisionGrid,
  car: CarState,
  spec: VehicleBody,
  gives: (obstacle: object) => boolean = () => false,
): boolean {
  setVehicle(spec, car, car);
  return overlap(grid, car, (obstacle) => blocks(obstacle) && !gives(obstacle)) !== undefined;
}

/**
 * True when the vehicle can be put at this pose. Nothing is open to it there: it has not driven
 * onto a ramp, so it must not stand in one either (REQ-067).
 */
export function hasRoom(grid: CarCollisionGrid, car: CarState, spec: VehicleBody): boolean {
  setVehicle(spec, car, car);
  return overlap(grid, car, solid) === undefined;
}

/** Everything that counts under the vehicle where it stands now. */
function under(
  grid: CarCollisionGrid,
  car: CarState,
  spec: VehicleBody,
  counts: (obstacle: Obstacle) => boolean,
): Obstacle[] {
  setVehicle(spec, car, car);
  const found = new Set<Obstacle>();
  for (;;) {
    const hit = overlap(grid, car, (obstacle) => counts(obstacle) && !found.has(obstacle));
    if (!hit) return [...found];
    found.add(hit.obstacle);
  }
}

/** A thing under a vehicle that crushes it. */
export interface RolledOver {
  readonly kind: CrushKind;
  /** The middle of the thing. */
  readonly x: number;
  readonly z: number;
  /** For drop of src/street/breakables.ts: out of the grid, so that it is crushed once. */
  readonly obstacle: object;
}

/** The posts and parked cars under the vehicle where it stands now. */
export function rolledOver(grid: CarCollisionGrid, car: CarState, spec: VehicleBody): RolledOver[] {
  return under(grid, car, spec, crushable).map((obstacle) => {
    const { minX, maxX, minZ, maxZ } = obstacle.bounds;
    return {
      kind: obstacle.kind as CrushKind,
      x: (minX + maxX) / 2,
      z: (minZ + maxZ) / 2,
      obstacle,
    };
  });
}

/** What the vehicle stands on and does not crush, each with its point next to the middle of the vehicle. */
export function standsOn(grid: CarCollisionGrid, car: CarState, spec: VehicleBody) {
  return under(grid, car, spec, (obstacle) => !crushable(obstacle)).map((obstacle) => {
    const { minX, maxX, minZ, maxZ } = obstacle.bounds;
    const point: PointXZ = [
      Math.min(maxX, Math.max(minX, car.x)),
      Math.min(maxZ, Math.max(minZ, car.z)),
    ];
    return { obstacle, point };
  });
}
