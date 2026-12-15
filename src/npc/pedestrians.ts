// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * People on the walking paths: they keep to the right, turn at corners, sometimes take a
 * crossing (after waiting for cars), keep apart from each other, step aside for the player
 * and never stand inside a building.
 */
import { circleOutOfBox, type Box } from "./collision";
import type { Pose, WalkGraph } from "./graph";

export interface Pedestrian {
  readonly id: number;
  edge: number;
  /** Metres walked along the edge from its start vertex in the walking direction. */
  t: number;
  /** True when walking from vertex a to vertex b of the edge. */
  forward: boolean;
  /** m/s */
  speed: number;
  /** Offset to the right of the path centre in m. */
  side: number;
  /** Displacement by pushes in m; it fades out. */
  pushX: number;
  pushZ: number;
  /** Walk cycle phase in radians. */
  phase: number;
  /** Seconds waited at the start of a crossing; 0 while walking. */
  waited: number;
  /** Seed of the clothing colours. */
  readonly look: number;
  heading: number;
}

export interface Pusher {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface PedestrianWorld {
  /** A number in [0, 1), from the seeded random numbers. */
  random(): number;
  insideFootprint(x: number, z: number): boolean;
  readonly cars: readonly { readonly x: number; readonly z: number; readonly speed: number }[];
  /** The walker and others who push people aside. */
  readonly pushers: readonly Pusher[];
  /** The player's car. */
  readonly boxes: readonly Box[];
}

/** Chance of taking a crossing where a path also goes on. */
const CROSS_CHANCE = 0.3;
/** A moving car this close to a crossing makes people wait. */
const CAR_NEAR = 18;
/** People give up waiting at a crossing after this many seconds (cars brake for them). */
const MAX_WAIT = 8;
/** People keep at least this far apart. */
export const PERSONAL_SPACE = 0.7;
export const PERSON_RADIUS = 0.3;
/** Pushes fade with this rate (1/s) and reach at most MAX_PUSH. */
const PUSH_FADE = 1.5;
const MAX_PUSH = 1.5;
/** Metres per walk cycle (two steps). */
const STRIDE = 1.4;

export function createPedestrian(
  id: number,
  edge: number,
  t: number,
  forward: boolean,
  speed: number,
  side: number,
  look: number,
): Pedestrian {
  return {
    id,
    edge,
    t,
    forward,
    speed,
    side,
    pushX: 0,
    pushZ: 0,
    phase: 0,
    waited: 0,
    look,
    heading: 0,
  };
}

function ends(walk: WalkGraph, person: Pedestrian) {
  const edge = walk.edges[person.edge];
  const a = edge?.a ?? 0;
  const b = edge?.b ?? 0;
  return person.forward ? [a, b] : [b, a];
}

/** The point on the path centre and the walking direction. */
function pathPoint(walk: WalkGraph, person: Pedestrian) {
  const [from = 0, to = 0] = ends(walk, person);
  const ax = walk.xs[from] ?? 0;
  const az = walk.zs[from] ?? 0;
  const dx = (walk.xs[to] ?? 0) - ax;
  const dz = (walk.zs[to] ?? 0) - az;
  const length = Math.hypot(dx, dz) || 1;
  return {
    x: ax + (dx / length) * person.t,
    z: az + (dz / length) * person.t,
    dx: dx / length,
    dz: dz / length,
  };
}

export function pedestrianPose(walk: WalkGraph, person: Pedestrian): Pose {
  const { x, z, dx, dz } = pathPoint(walk, person);
  return {
    // The right-hand normal of (dx, dz) is (-dz, dx).
    x: x - dz * person.side + person.pushX,
    z: z + dx * person.side + person.pushZ,
    heading: person.heading,
  };
}

function nextEdge(walk: WalkGraph, vertex: number, from: number, random: () => number) {
  const options = (walk.links[vertex] ?? []).filter((edge) => edge !== from);
  if (options.length === 0) return from;
  const crossings = options.filter((edge) => walk.edges[edge]?.crossing);
  const paths = options.filter((edge) => !walk.edges[edge]?.crossing);
  const pool =
    crossings.length > 0 && (paths.length === 0 || random() < CROSS_CHANCE) ? crossings : paths;
  return pool[Math.floor(random() * pool.length)] ?? from;
}

function distanceToSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0), 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

function carsNear(walk: WalkGraph, edge: number, world: PedestrianWorld) {
  const { a = 0, b = 0 } = walk.edges[edge] ?? {};
  const [ax, az, bx, bz] = [walk.xs[a] ?? 0, walk.zs[a] ?? 0, walk.xs[b] ?? 0, walk.zs[b] ?? 0];
  return world.cars.some(
    (car) => car.speed > 1 && distanceToSegment(car.x, car.z, ax, az, bx, bz) < CAR_NEAR,
  );
}

function walkOn(walk: WalkGraph, person: Pedestrian, dt: number, world: PedestrianWorld) {
  if (person.waited > 0) {
    if (person.waited < MAX_WAIT && carsNear(walk, person.edge, world)) {
      person.waited += dt;
      return;
    }
    person.waited = 0;
  }
  person.t += person.speed * dt;
  person.phase = (person.phase + (person.speed * dt * 2 * Math.PI) / STRIDE) % (2 * Math.PI);
  let length = walk.edges[person.edge]?.length ?? 0;
  while (person.t >= length) {
    const [, vertex = 0] = ends(walk, person);
    const edge = nextEdge(walk, vertex, person.edge, world.random);
    person.t -= length;
    person.edge = edge;
    person.forward = walk.edges[edge]?.a === vertex;
    length = walk.edges[edge]?.length ?? 0;
    if (walk.edges[edge]?.crossing && carsNear(walk, edge, world)) {
      person.t = 0;
      person.waited = dt;
      break;
    }
  }
  const { dx, dz } = pathPoint(walk, person);
  person.heading = Math.atan2(dx, dz);
}

function push(person: Pedestrian, x: number, z: number) {
  person.pushX += x;
  person.pushZ += z;
}

/** Moves everyone by dt seconds. */
export function stepPedestrians(
  walk: WalkGraph,
  people: readonly Pedestrian[],
  dt: number,
  world: PedestrianWorld,
): void {
  const fade = Math.exp(-PUSH_FADE * dt);
  const before = people.map(({ edge, t, forward }) => ({ edge, t, forward }));
  for (const person of people) {
    walkOn(walk, person, dt, world);
    person.pushX *= fade;
    person.pushZ *= fade;
  }
  const poses = people.map((person) => pedestrianPose(walk, person));
  people.forEach((person, i) => {
    const here = poses[i] as Pose;
    for (let j = i + 1; j < people.length; j++) {
      const there = poses[j] as Pose;
      const dx = here.x - there.x;
      const dz = here.z - there.z;
      const distance = Math.hypot(dx, dz);
      if (distance >= PERSONAL_SPACE) continue;
      const [ux, uz] = distance > 0 ? [dx / distance, dz / distance] : [1, 0];
      const share = (PERSONAL_SPACE - distance) / 2;
      push(person, ux * share, uz * share);
      push(people[j] as Pedestrian, -ux * share, -uz * share);
    }
    for (const pusher of world.pushers) {
      const dx = here.x - pusher.x;
      const dz = here.z - pusher.z;
      const distance = Math.hypot(dx, dz);
      const free = pusher.radius + PERSON_RADIUS;
      if (distance >= free) continue;
      const [ux, uz] = distance > 0 ? [dx / distance, dz / distance] : [1, 0];
      push(person, ux * (free - distance), uz * (free - distance));
    }
  });
  people.forEach((person, i) => {
    for (const box of world.boxes) {
      const pose = pedestrianPose(walk, person);
      const out = circleOutOfBox(pose.x, pose.z, PERSON_RADIUS, box);
      if (out) push(person, out.x - pose.x, out.z - pose.z);
    }
    const strength = Math.hypot(person.pushX, person.pushZ);
    if (strength > MAX_PUSH) {
      person.pushX *= MAX_PUSH / strength;
      person.pushZ *= MAX_PUSH / strength;
    }
    // Never inside a building: drop the push, then the side offset, and where the path
    // itself runs into a building (the pipeline cuts such paths), go back and turn round.
    const inside = () => {
      const pose = pedestrianPose(walk, person);
      return world.insideFootprint(pose.x, pose.z);
    };
    if (!inside()) return;
    person.pushX = 0;
    person.pushZ = 0;
    if (!inside()) return;
    person.side = 0;
    if (!inside()) return;
    const { edge, t, forward } = before[i] as (typeof before)[number];
    person.edge = edge;
    person.forward = !forward;
    person.t = (walk.edges[edge]?.length ?? 0) - t;
    person.heading += Math.PI;
  });
}
