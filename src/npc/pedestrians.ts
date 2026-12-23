// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * People on the walking paths: they keep to the right, turn at corners, sometimes take a
 * crossing (after waiting for cars), keep apart from each other, step aside for the player
 * and never stand inside a building. Each person has a small state machine (REQ-028): they
 * jump away from the player's car, look at a crash and greet the walker. The player's car
 * never touches anyone (REQ-031): people jump clear in time and shout at the driver.
 */
import { CAR_LENGTH, CAR_WIDTH } from "../car/spec";
import { circleExits, circleOutOfBox, type Box } from "./collision";
import type { Pose, WalkGraph } from "./graph";
import { SHOUT_SECONDS, shoutLine } from "./shout";

/** What a person does (REQ-028). */
export type PedestrianState = "walk" | "wait" | "cross" | "flee" | "look" | "greet";

/** A reaction that has just started. */
export interface PedestrianEvent {
  readonly kind: "flee" | "look" | "greet";
  readonly id: number;
}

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
  /** Seconds left in the flee state, and the jump velocity in m/s. */
  fleeing: number;
  jumpX: number;
  jumpZ: number;
  /** Sideways displacement of the jump in m; it fades out after the flee. */
  dodgeX: number;
  dodgeZ: number;
  /** Seconds left looking at the scene at (lookX, lookZ). */
  looking: number;
  lookX: number;
  lookZ: number;
  /** True after looking at the current picnic, until it is packed away. */
  sawPicnic: boolean;
  /** Seconds left greeting the walker; `greeted` stays true until the walker has gone. */
  greeting: number;
  greeted: boolean;
  /** Seconds left of the speech bubble, the index of its line and the jumps so far (REQ-031). */
  shouting: number;
  line: number;
  shouts: number;
  /** A-59: the person this one walks with, and how far (m) behind them. */
  mate?: Pedestrian;
  back?: number;
}

export interface Pusher {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/** A car that moves at people: where it is, the heading it moves in and its speed (m/s). */
export interface Threat {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly speed: number;
  /** Half the width of the band it sweeps (m); the player's car width without it. */
  readonly halfWidth?: number | undefined;
  /** Half the length of the player's vehicle (m); the red car's without it. */
  readonly halfLength?: number | undefined;
}

export interface PedestrianWorld {
  /** A number in [0, 1), from the seeded random numbers. */
  random: () => number;
  insideFootprint(x: number, z: number): boolean;
  /** How busy each path is (A-59): people choose between paths in this proportion. */
  readonly busy?: ArrayLike<number> | undefined;
  readonly cars: readonly { readonly x: number; readonly z: number; readonly speed: number }[];
  /** The walker and others who push people aside. */
  readonly pushers: readonly Pusher[];
  /** The player's car. */
  readonly boxes: readonly Box[];
  /** The player's car with its speed in m/s (signed, positive forwards). */
  readonly playerCar?: Threat | undefined;
  /**
   * REQ-039: thrown traffic cars, each with the heading it moves in (not the one it faces) and
   * its speed. People jump from their path as from the player's car.
   */
  readonly threats?: readonly Threat[];
  /** The walker, when the player is on foot. */
  readonly walker?: { readonly x: number; readonly z: number } | undefined;
  /** Crashes since the last step. */
  readonly crashes?: readonly { readonly x: number; readonly z: number }[];
  /** The centre of the exposed picnic blanket (REQ-035). */
  readonly picnic?: { readonly x: number; readonly z: number } | undefined;
  /** Called when a reaction starts. */
  onEvent?(event: PedestrianEvent): void;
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
/**
 * Somebody in a group who is more than PACE_SLACK m behind their place walks faster, and slower
 * when ahead of it: by this share of the speed per metre, at most PACE_CHANGE (A-59).
 */
const PACE_PER_METRE = 0.3;
const PACE_SLACK = 0.2;
const PACE_CHANGE = 0.3;
/** Metres per walk cycle (two steps). */
const STRIDE = 1.4;

// REQ-028 and REQ-031 (A-25, A-29: first guesses, to be tuned).
/** The player's car scares people within fleeRange (at least this distance, m) ... */
export const FLEE_RANGE = 8;
/** ... when it is faster than this (m/s; A-29) ... */
export const FLEE_SPEED = 1;
/** ... and they are within this distance (m) of the line it drives along. */
export const FLEE_PATH = 2;
/** People jump this far (m) beyond FLEE_PATH, in JUMP_SECONDS, and stay FLEE_SECONDS. */
const JUMP_MARGIN = 0.6;
export const JUMP_SECONDS = 0.4;
/** The jump ends at least this long (s) before the car arrives. */
export const FLEE_LEAD = 0.2;
/** People stand aside while the car comes within this distance (m) of them ... */
const HOLD_BAND = FLEE_PATH + JUMP_MARGIN + 1;
/** ... until its back has passed them, and for this long (s) after that. */
const HOLD_SECONDS = 0.5;
/** Nobody stands closer than this (m) to the player's car body (REQ-031). */
const CAR_GAP = 0.05;
const FLEE_SECONDS = 1.2;
/** The jump fades out with this rate (1/s) after the flee. */
const DODGE_FADE = 1.2;
/** People within this distance (m) of a crash look at it for LOOK_SECONDS. */
export const LOOK_RANGE = 25;
export const LOOK_SECONDS = 3;
/** People within this distance (m) glance at a picnic once. */
const PICNIC_LOOK_RANGE = 6;
/** People within this distance (m) of the walker greet them for GREET_SECONDS. */
export const GREET_RANGE = 2;
const GREET_SECONDS = 1.6;
/** The walker must go this far (m) away before the next greeting. */
const GREET_RESET = 4;
/** The highest arm raise of a wave in radians, and the wave swing on top of it. */
const RAISE = 2.5;
const WAVE = 0.3;

/** The place of the person at hand. Read it before the next writePose into it. */
const spot: Pose = { x: 0, z: 0, heading: 0 };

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
    fleeing: 0,
    jumpX: 0,
    jumpZ: 0,
    dodgeX: 0,
    dodgeZ: 0,
    looking: 0,
    lookX: 0,
    lookZ: 0,
    sawPicnic: false,
    greeting: 0,
    greeted: false,
    shouting: 0,
    line: 0,
    shouts: 0,
  };
}

/**
 * The distance (m) at which the player's car at `speed` m/s scares people: far enough for
 * the jump to end FLEE_LEAD before the car's front reaches them, and at least FLEE_RANGE.
 */
export function fleeRange(speed: number, halfLength = CAR_LENGTH / 2): number {
  const reach = halfLength + PERSON_RADIUS;
  return Math.max(FLEE_RANGE, Math.abs(speed) * (JUMP_SECONDS + FLEE_LEAD) + reach);
}

/** What the person does now (REQ-028). */
export function pedestrianState(walk: WalkGraph, person: Pedestrian): PedestrianState {
  if (person.fleeing > 0) return "flee";
  if (person.looking > 0) return "look";
  if (person.greeting > 0) return "greet";
  if (person.waited > 0) return "wait";
  return walk.edges[person.edge]?.crossing ? "cross" : "walk";
}

/** True while the person walks along the path (the legs swing). */
export function pedestrianMoving(person: Pedestrian): boolean {
  const busy = person.fleeing > 0 || person.looking > 0 || person.greeting > 0;
  return !busy && person.waited === 0 && person.speed > 0;
}

/** How far the right arm is raised in radians: a wave while greeting, else 0. */
export function armRaise(person: Pedestrian): number {
  if (person.greeting <= 0) return 0;
  const done = 1 - person.greeting / GREET_SECONDS;
  return RAISE * Math.sin(Math.PI * done) + WAVE * Math.sin(6 * Math.PI * done);
}

/** The vertex the person walks from (`far` false) or to (`far` true). */
function endVertex(walk: WalkGraph, person: Pedestrian, far: boolean): number {
  const edge = walk.edges[person.edge];
  return (person.forward === far ? edge?.b : edge?.a) ?? 0;
}

/** Writes the person's place and heading into `out`, so a step needs no new objects. */
export function writePose(walk: WalkGraph, person: Pedestrian, out: Pose): Pose {
  const from = endVertex(walk, person, false);
  const to = endVertex(walk, person, true);
  const ax = walk.xs[from] ?? 0;
  const az = walk.zs[from] ?? 0;
  let dx = (walk.xs[to] ?? 0) - ax;
  let dz = (walk.zs[to] ?? 0) - az;
  const length = Math.sqrt(dx * dx + dz * dz) || 1;
  dx /= length;
  dz /= length;
  // The right-hand normal of (dx, dz) is (-dz, dx).
  out.x = ax + dx * person.t - dz * person.side + person.pushX + person.dodgeX;
  out.z = az + dz * person.t + dx * person.side + person.pushZ + person.dodgeZ;
  out.heading = person.heading;
  return out;
}

export function pedestrianPose(walk: WalkGraph, person: Pedestrian): Pose {
  return writePose(walk, person, { x: 0, z: 0, heading: 0 });
}

function nextEdge(walk: WalkGraph, vertex: number, from: number, world: PedestrianWorld) {
  const { random, busy } = world;
  const options = (walk.links[vertex] ?? []).filter((edge) => edge !== from);
  if (options.length === 0) return from;
  const crossings = options.filter((edge) => walk.edges[edge]?.crossing);
  const paths = options.filter((edge) => !walk.edges[edge]?.crossing);
  const pool =
    crossings.length > 0 && (paths.length === 0 || random() < CROSS_CHANCE) ? crossings : paths;
  const share = (edge: number) => busy?.[edge] ?? 1;
  let left = random() * pool.reduce((sum, edge) => sum + share(edge), 0);
  const next = pool.find((edge) => (left -= share(edge)) < 0) ?? from;
  if (pool === crossings) return next;
  // Where the way gets quieter most people turn round, so a busy street stays busy (A-59).
  const calm = share(next) / share(from);
  return calm < 1 && random() >= calm ? from : next;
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

/**
 * The share of their speed that keeps somebody beside the first of the group. The slack stays
 * behind the first, so that the first comes to each corner first and chooses the way.
 */
function pace({ mate, back, edge, forward, t }: Pedestrian): number {
  if (mate?.edge !== edge || mate.forward !== forward) return 1;
  const gap = mate.t - (back ?? 0) - t;
  if (gap >= 0 && gap <= PACE_SLACK) return 1;
  return 1 + Math.min(PACE_CHANGE, Math.max(-PACE_CHANGE, gap * PACE_PER_METRE));
}

/** The path the first of the group took from this vertex; undefined when they did not. */
function mateEdge(walk: WalkGraph, { mate, edge, forward }: Pedestrian, vertex: number) {
  if (!mate) return undefined;
  // On the same path the other way: the first has turned round at this vertex.
  if (mate.edge === edge) return mate.forward === forward ? undefined : edge;
  const taken = walk.edges[mate.edge];
  return (mate.forward ? taken?.a : taken?.b) === vertex ? mate.edge : undefined;
}

function walkOn(walk: WalkGraph, person: Pedestrian, dt: number, world: PedestrianWorld) {
  if (person.waited > 0) {
    if (person.waited < MAX_WAIT && carsNear(walk, person.edge, world)) {
      person.waited += dt;
      return;
    }
    person.waited = 0;
  }
  const way = person.speed * pace(person) * dt;
  person.t += way;
  person.phase = (person.phase + (way * 2 * Math.PI) / STRIDE) % (2 * Math.PI);
  let length = walk.edges[person.edge]?.length ?? 0;
  while (person.t >= length) {
    const vertex = endVertex(walk, person, true);
    const edge = mateEdge(walk, person, vertex) ?? nextEdge(walk, vertex, person.edge, world);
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
  const from = endVertex(walk, person, false);
  const to = endVertex(walk, person, true);
  person.heading = Math.atan2(
    (walk.xs[to] ?? 0) - (walk.xs[from] ?? 0),
    (walk.zs[to] ?? 0) - (walk.zs[from] ?? 0),
  );
}

function push(person: Pedestrian, x: number, z: number) {
  person.pushX += x;
  person.pushZ += z;
}

/**
 * Where the person stands relative to the player's car or a thrown car (REQ-039) when it comes
 * at them within the flee range and within `band` m of the line it moves along: with `passing`
 * until its back has passed them, else only while its centre is before them. It returns the direction it moves in, and the person's offset to the
 * left of that line. Undefined when no car is a danger.
 */
function threat(
  walk: WalkGraph,
  person: Pedestrian,
  world: PedestrianWorld,
  band: number,
  passing: boolean,
) {
  const { playerCar, threats } = world;
  const danger = playerCar && threatOf(playerCar, walk, person, band, passing);
  if (danger || !threats) return danger;
  for (const car of threats) {
    const other = threatOf(car, walk, person, band, passing);
    if (other) return other;
  }
  return undefined;
}

function threatOf(
  car: Threat,
  walk: WalkGraph,
  person: Pedestrian,
  band: number,
  passing: boolean,
) {
  if (Math.abs(car.speed) <= FLEE_SPEED) return undefined;
  // A wider car (a thrown car sliding sideways) widens the band and the jump.
  const wider = Math.max(0, (car.halfWidth ?? CAR_WIDTH / 2) - CAR_WIDTH / 2);
  const here = writePose(walk, person, spot);
  const dx = here.x - car.x;
  const dz = here.z - car.z;
  const halfLength = car.halfLength ?? CAR_LENGTH / 2;
  if (Math.hypot(dx, dz) > fleeRange(car.speed, halfLength)) return undefined;
  // The direction the car moves in, and its left (cos h, -sin h) for that direction.
  const sign = Math.sign(car.speed);
  const fx = Math.sin(car.heading) * sign;
  const fz = Math.cos(car.heading) * sign;
  const along = dx * fx + dz * fz;
  const left = dx * fz - dz * fx;
  const behind = passing ? halfLength + PERSON_RADIUS : 0;
  if (along <= -behind || Math.abs(left) > band + wider) return undefined;
  return { x: here.x, z: here.z, fx, fz, left, wider };
}

/** Starts a jump away from the line of the player's car, if it comes at the person. */
function scare(walk: WalkGraph, person: Pedestrian, world: PedestrianWorld): boolean {
  const danger = threat(walk, person, world, FLEE_PATH, false);
  if (!danger) return false;
  const { x, z, fx, fz, left, wider } = danger;
  // Away from the line; straight ahead, odd ids jump right and even ids left. Where walls
  // stand on both sides, they stay put: the car pushes them along (keepClear).
  const away = left !== 0 ? Math.sign(left) : person.id % 2 === 1 ? -1 : 1;
  const jump = (to: number) => to * (FLEE_PATH + wider + JUMP_MARGIN) - left;
  const open = (to: number) => !world.insideFootprint(x + fz * jump(to), z - fx * jump(to));
  const side = [away, -away].find(open);
  person.fleeing = FLEE_SECONDS;
  person.jumpX = side === undefined ? 0 : (fz * jump(side)) / JUMP_SECONDS;
  person.jumpZ = side === undefined ? 0 : (-fx * jump(side)) / JUMP_SECONDS;
  return true;
}

/** Starts or stops the reactions of REQ-028; returns true while the person stands still. */
function react(walk: WalkGraph, person: Pedestrian, dt: number, world: PedestrianWorld) {
  const emit = (kind: PedestrianEvent["kind"]) => world.onEvent?.({ kind, id: person.id });
  if (!world.picnic) person.sawPicnic = false;
  person.shouting = Math.max(0, person.shouting - dt);
  if (person.fleeing <= 0 && scare(walk, person, world)) {
    person.shouts += 1;
    person.shouting = SHOUT_SECONDS;
    person.line = shoutLine(person.id, person.shouts);
    emit("flee");
  }
  if (person.fleeing > 0) {
    const moving = Math.min(dt, Math.max(0, person.fleeing - (FLEE_SECONDS - JUMP_SECONDS)));
    person.dodgeX += person.jumpX * moving;
    person.dodgeZ += person.jumpZ * moving;
    person.fleeing = Math.max(0, person.fleeing - dt);
    // After the jump they stay aside while the car still comes at them.
    if (moving === 0 && threat(walk, person, world, HOLD_BAND, true)) {
      person.fleeing = Math.max(person.fleeing, HOLD_SECONDS);
    }
    person.looking = 0;
    person.greeting = 0;
    return true;
  }
  const fade = Math.exp(-DODGE_FADE * dt);
  person.dodgeX *= fade;
  person.dodgeZ *= fade;
  const pose = writePose(walk, person, spot);
  const crash = world.crashes?.find(({ x, z }) => Math.hypot(x - pose.x, z - pose.z) <= LOOK_RANGE);
  const picnic = world.picnic;
  const noticePicnic =
    !crash &&
    picnic &&
    !person.sawPicnic &&
    person.looking === 0 &&
    Math.hypot(picnic.x - pose.x, picnic.z - pose.z) <= PICNIC_LOOK_RANGE;
  const target = crash ?? (noticePicnic ? picnic : undefined);
  if (target) {
    if (noticePicnic) person.sawPicnic = true;
    person.looking = LOOK_SECONDS;
    person.lookX = target.x;
    person.lookZ = target.z;
    person.greeting = 0;
    emit("look");
  }
  if (person.looking > 0) {
    person.heading = Math.atan2(person.lookX - pose.x, person.lookZ - pose.z);
    person.looking = Math.max(0, person.looking - dt);
    return true;
  }
  const walker = world.walker;
  const distance = walker ? Math.hypot(walker.x - pose.x, walker.z - pose.z) : Infinity;
  if (distance > GREET_RESET) person.greeted = false;
  if (walker && distance <= GREET_RANGE && !person.greeted) {
    person.greeted = true;
    person.greeting = GREET_SECONDS;
    emit("greet");
  }
  if (person.greeting > 0) {
    if (walker) person.heading = Math.atan2(walker.x - pose.x, walker.z - pose.z);
    person.greeting = Math.max(0, person.greeting - dt);
    return true;
  }
  return false;
}

/** Edge (m) of a grid cell for the neighbour checks: only people in touching cells can be close. */
const CELL = 1;
/** Hash buckets of the grid, a power of two well above the number of people. */
const BUCKETS = 1024;

/**
 * Work space of a step, shared by all steps and grown when a crowd is larger than before, so
 * that a step allocates nothing per person.
 */
const heads = new Int32Array(BUCKETS);
let links = new Int32Array(0);
let xs = new Float64Array(0);
let zs = new Float64Array(0);
let edgesBefore = new Int32Array(0);
let tBefore = new Float64Array(0);
let forwardBefore = new Uint8Array(0);

function makeRoom(count: number) {
  if (links.length >= count) return;
  links = new Int32Array(count);
  xs = new Float64Array(count);
  zs = new Float64Array(count);
  edgesBefore = new Int32Array(count);
  tBefore = new Float64Array(count);
  forwardBefore = new Uint8Array(count);
}

function bucketOf(cx: number, cz: number): number {
  return (Math.imul(cx, 73_856_093) ^ Math.imul(cz, 19_349_663)) & (BUCKETS - 1);
}

/** Pushes the two people apart when they are closer than PERSONAL_SPACE. */
function keepApart(people: readonly Pedestrian[], first: number, second: number) {
  const dx = (xs[first] as number) - (xs[second] as number);
  const dz = (zs[first] as number) - (zs[second] as number);
  const squared = dx * dx + dz * dz;
  if (squared >= PERSONAL_SPACE * PERSONAL_SPACE) return;
  const distance = Math.sqrt(squared);
  const share = (PERSONAL_SPACE - distance) / 2;
  const ux = distance > 0 ? dx / distance : 1;
  const uz = distance > 0 ? dz / distance : 0;
  push(people[first] as Pedestrian, ux * share, uz * share);
  push(people[second] as Pedestrian, -ux * share, -uz * share);
}

/** Pushes apart everybody who is too close to somebody else, from their places in xs and zs. */
function separate(people: readonly Pedestrian[]) {
  heads.fill(-1);
  for (let i = 0; i < people.length; i++) {
    const cx = Math.floor((xs[i] as number) / CELL);
    const cz = Math.floor((zs[i] as number) / CELL);
    for (let nx = cx - 1; nx <= cx + 1; nx++) {
      for (let nz = cz - 1; nz <= cz + 1; nz++) {
        // Two of the nine cells can share a bucket: the cell test counts each neighbour once.
        for (let j = heads[bucketOf(nx, nz)] as number; j >= 0; j = links[j] as number) {
          const inCell =
            Math.floor((xs[j] as number) / CELL) === nx &&
            Math.floor((zs[j] as number) / CELL) === nz;
          if (inCell) keepApart(people, j, i);
        }
      }
    }
    const bucket = bucketOf(cx, cz);
    links[i] = heads[bucket] as number;
    heads[bucket] = i;
  }
}

function inBuilding(walk: WalkGraph, person: Pedestrian, world: PedestrianWorld): boolean {
  const { x, z } = writePose(walk, person, spot);
  return world.insideFootprint(x, z);
}

/**
 * Never inside a building: drop the push, then the side offset, and where the path itself runs
 * into a building (the pipeline cuts such paths), go back to the place before and turn round.
 */
function leaveBuilding(walk: WalkGraph, person: Pedestrian, i: number, world: PedestrianWorld) {
  if (!inBuilding(walk, person, world)) return;
  person.pushX = 0;
  person.pushZ = 0;
  person.dodgeX = 0;
  person.dodgeZ = 0;
  if (!inBuilding(walk, person, world)) return;
  person.side = 0;
  if (!inBuilding(walk, person, world)) return;
  const edge = edgesBefore[i] as number;
  person.edge = edge;
  person.forward = forwardBefore[i] !== 1;
  person.t = (walk.edges[edge]?.length ?? 0) - (tBefore[i] as number);
  person.heading += Math.PI;
}

/** Moves everyone by dt seconds. */
export function stepPedestrians(
  walk: WalkGraph,
  people: readonly Pedestrian[],
  dt: number,
  world: PedestrianWorld,
): void {
  makeRoom(people.length);
  const fade = Math.exp(-PUSH_FADE * dt);
  for (const [i, person] of people.entries()) {
    edgesBefore[i] = person.edge;
    tBefore[i] = person.t;
    forwardBefore[i] = person.forward ? 1 : 0;
    if (!react(walk, person, dt, world)) walkOn(walk, person, dt, world);
    person.pushX *= fade;
    person.pushZ *= fade;
    const { x, z } = writePose(walk, person, spot);
    xs[i] = x;
    zs[i] = z;
  }
  separate(people);
  for (const pusher of world.pushers) {
    const free = pusher.radius + PERSON_RADIUS;
    for (const [i, person] of people.entries()) {
      const dx = (xs[i] as number) - pusher.x;
      const dz = (zs[i] as number) - pusher.z;
      const distance = Math.hypot(dx, dz);
      if (distance >= free) continue;
      const [ux, uz] = distance > 0 ? [dx / distance, dz / distance] : [1, 0];
      push(person, ux * (free - distance), uz * (free - distance));
    }
  }
  for (const [i, person] of people.entries()) {
    for (const box of world.boxes) {
      const { x, z } = writePose(walk, person, spot);
      const out = circleOutOfBox(x, z, PERSON_RADIUS, box);
      if (out) push(person, out.x - x, out.z - z);
    }
    const strength = Math.hypot(person.pushX, person.pushZ);
    if (strength > MAX_PUSH) {
      person.pushX *= MAX_PUSH / strength;
      person.pushZ *= MAX_PUSH / strength;
    }
    leaveBuilding(walk, person, i, world);
  }
  for (const person of people) for (const box of world.boxes) keepClear(walk, person, box, world);
}

/**
 * Moves a person who would touch the player's car to just past its nearest side that is not
 * inside a building; where every side is, past the nearest side (REQ-031: never under it).
 */
function keepClear(walk: WalkGraph, person: Pedestrian, box: Box, world: PedestrianWorld) {
  const pose = pedestrianPose(walk, person);
  const exits = circleExits(pose.x, pose.z, PERSON_RADIUS + CAR_GAP, box);
  const [nearest] = exits;
  if (!nearest) return;
  const exit = exits.find((spot) => !world.insideFootprint(spot.x, spot.z)) ?? nearest;
  person.dodgeX += exit.x - pose.x;
  person.dodgeZ += exit.z - pose.z;
}
