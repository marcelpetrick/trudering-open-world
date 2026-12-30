// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * People on the walking paths: they keep to the right, turn at corners, sometimes take a
 * crossing (after waiting for cars), keep apart from each other, step aside for the player
 * and never stand inside a building. Each person has a small state machine (REQ-028): they
 * jump away from the player's car, look at a crash, greet the walker and scold whoever breaks something
 * (REQ-088). The player's car
 * never touches anyone (REQ-031): people jump clear in time and shout at the driver. Those who
 * walk a dog (REQ-087) also pause and jog, and take no way through a hedge (dogWalkers.ts). A fence
 * stops everybody (CR-09), whatever pushes them. Who is hit
 * by water or paint (REQ-096) stands for a moment (splash.ts). Who hears the player honk (REQ-086)
 * looks at them.
 */
import { CAR_LENGTH, CAR_WIDTH } from "../car/spec";
import {
  circleExits,
  circleOutOfBox,
  wayAngle,
  type Box,
  type MovingCar,
  type Velocity,
} from "../cars/collision";
import type { FenceBetween } from "../street/fenceBetween";
import {
  JOG_SPEED,
  PAUSE_SECONDS,
  dogHome,
  gaitOf,
  nearCrossing,
  CYCLE,
  type Dog,
} from "./dogWalkers";
import type { Pose, WalkEdge, WalkGraph } from "./graph";
import { nearestOf, type Who } from "./share";
import { SHOUT_SECONDS, shoutLine } from "./shout";
import {
  ASIDE,
  ASIDE_SECONDS,
  LANE_ROOM,
  REACT_SECONDS,
  isReacting,
  reacts,
  splashLine,
  splashRow,
  type Splash,
} from "./splash";
import { wayOf, waysOf } from "./walkWays";

/** What a person does (REQ-028). Only people with a dog pause and jog (REQ-087). */
export type PedestrianState =
  "walk" | "wait" | "cross" | "flee" | "splashed" | "scold" | "look" | "greet" | "pause" | "jog";

/** A reaction that has just started. */
export interface PedestrianEvent {
  readonly kind: "flee" | "splash" | "look" | "greet";
  readonly id: number;
  /** REQ-088: the player's vehicle or something else, only for a flee. */
  readonly by?: "player" | "other";
  /** REQ-104: whose vehicle it was. */
  readonly who?: Who | undefined;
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
  /** Seconds left in the flee state, and the velocity (m/s) of the jump or of a step aside. */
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
  /** REQ-086: true while they look at the vehicle of the player, and when (s) they last heard it honk. */
  follows: boolean;
  honkedAt: number;
  /** True after looking at the current picnic, until it is packed away. */
  sawPicnic: boolean;
  /** Seconds left greeting the walker; `greeted` stays true until the walker has gone. */
  greeting: number;
  greeted: boolean;
  /** REQ-088: seconds left scolding the player. */
  scolding: number;
  /** Seconds left of the speech bubble, the index of its line and the jumps so far (REQ-031). */
  shouting: number;
  line: number;
  shouts: number;
  /** True while they walk round something, and the seconds they have got nowhere. */
  detour: boolean;
  held: number;
  /** A-59: the person this one walks with, and how far (m) behind them. */
  mate?: Pedestrian | undefined;
  back?: number | undefined;
  /** REQ-087: their dog, and how far (m) they have walked since their last pause, at most CYCLE. */
  dog: Dog;
  cycle: number;
  /** Seconds left of the pause, and true while they jog. */
  resting: number;
  jogging: boolean;
  /** REQ-096: the water or paint on their clothes, and what they do about it. */
  splash?: Splash | undefined;
}

interface Place {
  readonly x: number;
  readonly z: number;
}

export interface Pusher {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/** A car that moves at people: where it is, the heading it moves in and its speed (m/s). */
export interface Threat extends MovingCar {
  /** Half the width of the band it sweeps (m); the player's car width without it. */
  readonly halfWidth?: number | undefined;
  /** Half the length of the player's vehicle (m); the red car's without it. */
  readonly halfLength?: number | undefined;
}

/** Something people keep out of; without a speed it stands still. */
export type Solid = Box & Partial<Velocity>;

/** The light for people at the start of a crossing; "off" where there is none, or a dark one. */
export interface WalkLight {
  (edge: number): "red" | "green" | "off";
  /**
   * True when somebody on the crossing `from` goes on over `to` at red: they are the two halves of one
   * crossing. At a corner the second one leads over the other road. Without it they always go on.
   */
  readonly goesOn?: (from: number, to: number) => boolean;
}

export interface PedestrianWorld {
  /** A number in [0, 1), from the seeded random numbers. */
  random: () => number;
  insideFootprint(x: number, z: number): boolean;
  /** REQ-026: the lights for people at crossings. */
  readonly walkLight?: WalkLight | undefined;
  /** How busy each path is (A-59): people choose between paths in this proportion. */
  readonly busy?: ArrayLike<number> | undefined;
  /** The cars of the traffic. With a size, people keep out of them. */
  readonly cars: readonly ({
    readonly x: number;
    readonly z: number;
    readonly speed: number;
    readonly asks?: boolean;
  } & (Box | { readonly halfLength?: undefined }))[];
  /** The walker and others who push people aside. */
  readonly pushers: readonly Pusher[];
  /** The player's car, thrown cars and what lies on the street. */
  readonly boxes: readonly Solid[];
  /** The cars of the players with their speed in m/s (signed, positive forwards). */
  readonly playerCars?: readonly (Threat & { readonly who?: Who })[];
  /**
   * REQ-039: thrown traffic cars, each with the heading it moves in (not the one it faces) and
   * its speed. People jump from their path as from the player's car.
   */
  readonly threats?: readonly Threat[];
  /** The players who are on foot. */
  readonly walkers?: readonly Place[];
  /** REQ-088: where the players are: people scold at the nearest one. */
  readonly players?: readonly Place[];
  /** Crashes since the last step. */
  readonly crashes?: readonly { readonly x: number; readonly z: number }[];
  /** The centres of the exposed picnic blankets (REQ-035). */
  readonly picnics?: readonly Place[];
  /** CR-09, REQ-087: true for a path that nobody takes, or nobody with a dog (dogWalkers.ts). */
  readonly closed?: ((edge: number, withDog: boolean) => boolean) | undefined;
  /** CR-09: nobody goes through a fence. REQ-087: with a dog they look for a side without a hedge. */
  readonly fenceBetween?: FenceBetween | undefined;
  /** REQ-096: how far (m) a place is from the middle of a lane, at most LANE_ROOM (splash.ts). */
  readonly laneRoom?: ((x: number, z: number) => number) | undefined;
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
/** Metres per walk cycle (two steps), and the leg swing (rad); while they jog, both are longer. */
const STRIDE = 1.4;
const WALK_SWING = 0.45;
const JOG_STRIDE = 2;
const JOG_SWING = 0.7;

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
/** So far (m) from the line of the car somebody just has room beside it. */
const BESIDE_CAR = CAR_WIDTH / 2 + PERSON_RADIUS + 2 * CAR_GAP;

// A-59: how people get round what stands in their way. Faster things scare them (FLEE_SPEED).
/** Nobody comes closer than this (m) to somebody else by their own step. */
const NO_CLOSER = 0.35;
/** Nobody moves faster than this (m/s), 0.28 m in a step, except away from a fast car. */
const FASTEST_MOVE = 8.5;
/** People see a thing in their way from this distance (m) ... */
const LOOK_AHEAD = 2.5;
/** ... leave this much room (m) between it and their body ... */
const WIDE_BERTH = 0.1;
/** ... and turn round when they would have to go farther aside than this (m) ... */
const LONGEST_DETOUR = 4;
/** ... or have got nowhere for this long (s). */
const HELD_SECONDS = 6;
/** Where a house closes the straight way, a step turns by the first of these angles (rad) that is open. */
const ROUND_CORNER = [0.6, -0.6, 1.2, -1.2];
/** Somebody who creeps along at less than this share of their speed gets nowhere. */
const SLOWEST_WALK = 0.1;
const FLEE_SECONDS = 1.2;
/** The jump fades out with this rate (1/s) after the flee. */
const DODGE_FADE = 1.2;
/** People within this distance (m) of a crash look at it for LOOK_SECONDS. */
export const LOOK_RANGE = 25;
export const LOOK_SECONDS = 3;
/** REQ-086: people within this distance (m) of a honk of the player look at them for HONK_LOOK (s) ... */
export const HONK_RANGE = 12;
export const HONK_LOOK = 1.2;
/** ... and not again before this time (s) is over. */
export const HONK_AGAIN = 10;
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
/** REQ-088 (A-88): who saw the player break something scolds for so long (s) ... */
export const SCOLD_SECONDS = 3.5;
/** ... with an arm that goes up and down in this time (s), and shakes so fast (rad/s). */
const SCOLD_EASE = 0.4;
const SHAKE = 11;

/** The place of the person at hand. Read it before the next writePose into it. */
const spot: Pose = { x: 0, z: 0, heading: 0 };
/** The place of their dog; only writeDogHome uses it. */
const home: Pose = { x: 0, z: 0, heading: 0 };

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
    follows: false,
    honkedAt: -Infinity,
    sawPicnic: false,
    greeting: 0,
    greeted: false,
    scolding: 0,
    shouting: 0,
    line: 0,
    shouts: 0,
    detour: false,
    held: 0,
    dog: 0,
    cycle: 0,
    resting: 0,
    jogging: false,
    // Here from the start: a person who changes their shape later makes every step slower.
    splash: undefined,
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
  if (isReacting(person.splash)) return "splashed";
  if (person.scolding > 0) return "scold";
  if (person.looking > 0) return "look";
  if (person.greeting > 0) return "greet";
  if (person.resting > 0) return "pause";
  if (person.waited > 0) return "wait";
  if (walk.edges[person.edge]?.crossing) return "cross";
  return person.jogging ? "jog" : "walk";
}

/** REQ-086: what they do when they have time to look at a honk. Nobody stops on a crossing. */
const AT_LEISURE: ReadonlySet<PedestrianState> = new Set(["walk", "wait", "pause", "jog"]);

/**
 * REQ-086: the player honks at (x, z), `height` m above the ground, `time` s after the start. True when
 * this person now looks at them.
 */
export function noticeHonk(
  walk: WalkGraph,
  person: Pedestrian,
  x: number,
  z: number,
  height: number,
  time: number,
): boolean {
  const pose = writePose(walk, person, spot);
  if (Math.hypot(x - pose.x, height, z - pose.z) > HONK_RANGE) return false;
  if (time - person.honkedAt < HONK_AGAIN) return false;
  if (!AT_LEISURE.has(pedestrianState(walk, person))) return false;
  person.honkedAt = time;
  person.looking = HONK_LOOK;
  person.follows = true;
  person.lookX = x;
  person.lookZ = z;
  return true;
}

/** True while the person walks along the path (the legs swing). */
export function pedestrianMoving(person: Pedestrian): boolean {
  const busy =
    person.fleeing > 0 ||
    person.scolding > 0 ||
    person.looking > 0 ||
    person.greeting > 0 ||
    isReacting(person.splash);
  return !busy && person.resting === 0 && person.waited === 0 && person.speed > 0;
}

/** How far their legs swing now (rad). */
export function legSwing(person: Pedestrian): number {
  if (!pedestrianMoving(person)) return 0;
  return person.jogging ? JOG_SWING : WALK_SWING;
}

/** How far the arm of somebody who scolds is up, 0 to 1. */
const scoldLift = ({ scolding }: Pedestrian): number =>
  Math.min(1, scolding / SCOLD_EASE, (SCOLD_SECONDS - scolding) / SCOLD_EASE);

/** REQ-088: they begin to scold the player, or go on with it; the arm stays where it is. */
export function startScold(person: Pedestrian): void {
  const lift = person.scolding > 0 ? scoldLift(person) : 0;
  person.scolding = SCOLD_SECONDS - lift * SCOLD_EASE;
}

/** How far the right arm is raised in radians: a wave while greeting or scolding, else 0. */
export function armRaise(person: Pedestrian): number {
  if (person.scolding > 0) {
    return scoldLift(person) * (0.9 * RAISE + WAVE * Math.sin(SHAKE * person.scolding));
  }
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
  const ways = waysOf(walk);
  const way = wayOf(walk, person.edge, person.forward);
  const ax = ways[way] as number;
  const az = ways[way + 1] as number;
  const dx = ways[way + 2] as number;
  const dz = ways[way + 3] as number;
  // The right-hand normal of (dx, dz) is (-dz, dx).
  out.x = ax + dx * person.t - dz * person.side + person.pushX + person.dodgeX;
  out.z = az + dz * person.t + dx * person.side + person.pushZ + person.dodgeZ;
  out.heading = person.heading;
  return out;
}

export function pedestrianPose(walk: WalkGraph, person: Pedestrian): Pose {
  return writePose(walk, person, { x: 0, z: 0, heading: 0 });
}

/** The direction in which the person's path leads them. */
export function wayHeading(walk: WalkGraph, person: Pedestrian): number {
  return waysOf(walk)[wayOf(walk, person.edge, person.forward) + 4] as number;
}

/**
 * REQ-087: writes the place where the dog of the person belongs. It does not turn with somebody who
 * looks at something.
 */
export function writeDogHome(
  walk: WalkGraph,
  person: Pedestrian,
  out: { x: number; z: number },
): void {
  writePose(walk, person, home);
  home.heading = wayHeading(walk, person);
  dogHome(home, out);
}

type Way = readonly [ax: number, az: number, bx: number, bz: number];

/** CR-09: true when a fence stands between two places. */
const overFence = (
  { fenceBetween }: PedestrianWorld,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean => fenceBetween?.(ax, az, bx, bz, "standing", "fence") ?? false;

/** True when a fence stands between two places, or for somebody with a dog a hedge (REQ-087). */
const fenced = ({ dog }: Pedestrian, world: PedestrianWorld, ...way: Way): boolean =>
  dog > 0 ? (world.fenceBetween?.(...way, "standing") ?? false) : overFence(world, ...way);

function nextEdge(walk: WalkGraph, vertex: number, person: Pedestrian, world: PedestrianWorld) {
  const { random, busy } = world;
  const from = person.edge;
  const shut = (edge: number) => world.closed?.(edge, person.dog > 0) ?? false;
  const options = (walk.links[vertex] ?? []).filter((edge) => edge !== from && !shut(edge));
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
    (car) =>
      (car.speed > 1 || car.asks === true) &&
      distanceToSegment(car.x, car.z, ax, az, bx, bz) < CAR_NEAR,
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

/** The place of the person before a change of their path. */
const corner: Pose = { x: 0, z: 0, heading: 0 };

/** Changes the path of the person; they stay where they are and drift to their new side of it. */
function changePath(walk: WalkGraph, person: Pedestrian, change: () => void) {
  writePose(walk, person, corner);
  change();
  const { x, z } = writePose(walk, person, spot);
  person.dodgeX += corner.x - x;
  person.dodgeZ += corner.z - z;
}

function turnRound(walk: WalkGraph, person: Pedestrian) {
  person.held = 0;
  changePath(walk, person, () => {
    person.t = (walk.edges[person.edge] as WalkEdge).length - person.t;
    person.forward = !person.forward;
  });
}

const nothing: readonly never[] = [];

/** From this distance (m) people walk round a thing: what they see, their body and the berth. */
const SIGHT = LOOK_AHEAD + PERSON_RADIUS + WIDE_BERTH;
/** Edge (m) of a cell of the grid with the things in the way, and its hash buckets (a power of 2). */
const THING_CELL = 8;
const THING_BUCKETS = 1024;
/** The things in the way, and for each cell a list of those within SIGHT of somebody in it. */
let things: readonly Solid[] = [];
const firstThing = new Int32Array(THING_BUCKETS);
let nextThing = new Int32Array(0);
let thingOf = new Int32Array(0);

const thingBucket = (cx: number, cz: number) => hashOf(cx, cz) & (THING_BUCKETS - 1);

/** Puts every thing into all cells from which somebody may see it, so that a look needs one cell. */
function placeThings(solid: readonly Solid[]) {
  things = solid;
  firstThing.fill(-1);
  let used = 0;
  // From the last to the first, so that each list has the order of the things.
  for (let i = solid.length - 1; i >= 0; i--) {
    const { x, z, halfLength, halfWidth } = solid[i] as Solid;
    const far = SIGHT + halfLength + halfWidth;
    const toX = Math.floor((x + far) / THING_CELL);
    const toZ = Math.floor((z + far) / THING_CELL);
    for (let cx = Math.floor((x - far) / THING_CELL); cx <= toX; cx++) {
      for (let cz = Math.floor((z - far) / THING_CELL); cz <= toZ; cz++) {
        const bucket = thingBucket(cx, cz);
        const first = firstThing[bucket] as number;
        // Two cells can share a bucket: the thing is in it once.
        if (first >= 0 && thingOf[first] === i) continue;
        if (used === thingOf.length) [nextThing, thingOf] = [longer(nextThing), longer(thingOf)];
        nextThing[used] = first;
        thingOf[used] = i;
        firstThing[bucket] = used++;
      }
    }
  }
}

/** The same list with more room. */
function longer(list: Int32Array<ArrayBuffer>) {
  const more = new Int32Array(2 * list.length + 256);
  more.set(list);
  return more;
}

/**
 * The things that may be within `reach` m (at most SIGHT) of (x, z). Most people have none, so it
 * costs little, however many felled trees lie around (REQ-059).
 */
function nearTo(x: number, z: number, reach: number): readonly Solid[] {
  let near: Solid[] | undefined;
  const bucket = thingBucket(Math.floor(x / THING_CELL), Math.floor(z / THING_CELL));
  for (let at = firstThing[bucket] as number; at >= 0; at = nextThing[at] as number) {
    const box = things[thingOf[at] as number] as Solid;
    const far = reach + box.halfLength + box.halfWidth;
    if ((box.x - x) ** 2 + (box.z - z) ** 2 < far * far) (near ??= []).push(box);
  }
  return near ?? nothing;
}

/** A rectangle along the path: how far it reaches along it and to the right of it. */
interface Span {
  from: number;
  to: number;
  left: number;
  right: number;
}

/** The things that block the band from `low` to `high`, joined where nobody fits between them. */
function blockade(spans: readonly Span[], low: number, high: number): Span | undefined {
  let all: Span | undefined;
  let rest = spans;
  for (;;) {
    const [left, right] = all ? [all.left, all.right] : [low, high];
    const next = rest.find((span) => span.left < right && span.right > left);
    if (!next) return all;
    rest = rest.filter((span) => span !== next);
    all = {
      from: Math.min(next.from, all?.from ?? Infinity),
      to: Math.max(next.to, all?.to ?? -Infinity),
      left: Math.min(next.left, all?.left ?? Infinity),
      right: Math.max(next.right, all?.right ?? -Infinity),
    };
  }
}

/**
 * Leads the person round what stands in their way, on the nearer side that is open, or turns them
 * round when both are closed. Returns how far (m) they may walk along the path meanwhile.
 */
function walkRound(
  walk: WalkGraph,
  person: Pedestrian,
  dt: number,
  world: PedestrianWorld,
): number {
  person.detour = false;
  const { x, z } = writePose(walk, person, spot);
  const near = nearTo(x, z, SIGHT).filter(isSlow);
  if (near.length === 0) return Infinity;
  const from = endVertex(walk, person, false);
  const to = endVertex(walk, person, true);
  const [ax, az] = [walk.xs[from] as number, walk.zs[from] as number];
  const heading = Math.atan2((walk.xs[to] as number) - ax, (walk.zs[to] as number) - az);
  const [dx, dz] = [Math.sin(heading), Math.cos(heading)];
  const along = (x - ax) * dx + (z - az) * dz;
  const aside = (z - az) * dx - (x - ax) * dz;
  const { length } = walk.edges[person.edge] as WalkEdge;
  const seen = Math.min(along + LOOK_AHEAD, length) + PERSON_RADIUS;
  const spans = near
    .map((box): Span => {
      const [sin, cos] = [Math.sin(box.heading - heading), Math.cos(box.heading - heading)];
      const wide = PERSON_RADIUS + WIDE_BERTH;
      const long = box.halfLength * Math.abs(cos) + box.halfWidth * Math.abs(sin) + wide;
      const across = box.halfLength * Math.abs(sin) + box.halfWidth * Math.abs(cos) + wide;
      const at = (box.x - ax) * dx + (box.z - az) * dz;
      const side = (box.z - az) * dx - (box.x - ax) * dz;
      return { from: at - long, to: at + long, left: side - across, right: side + across };
    })
    .filter((span) => span.to > along && span.from < seen);
  const block = blockade(spans, Math.min(person.side, aside), Math.max(person.side, aside));
  if (!block) return Infinity;
  const open = (side: number) => {
    if (Math.abs(side - person.side) > LONGEST_DETOUR) return false;
    const placeAt = (at: number, off: number) =>
      [ax + dx * at - dz * off, az + dz * at + dx * off] as const;
    const beside = placeAt(Math.max(along, block.from), side);
    const past = placeAt(block.to, side);
    if (world.insideFootprint(...beside) || world.insideFootprint(...past)) return false;
    // There is no fence on the way out, past the thing and back, and with a dog no hedge.
    const way = [[x, z] as const, beside, past, placeAt(block.to, person.side)];
    return !way.some(
      (to, i) => i > 0 && fenced(person, world, ...(way[i - 1] as typeof to), ...to),
    );
  };
  const cost = (side: number) => Math.abs(side - aside) + Math.abs(side - person.side);
  const before = along <= block.from;
  // Where the thing is on their right, they leave room for people who come the other way.
  const leftWays = [block.left - PERSONAL_SPACE, block.left];
  const rightWays = [block.right];
  const leftFirst = before
    ? cost(block.left) < cost(block.right)
    : aside < (block.left + block.right) / 2;
  const [first, second] = leftFirst ? [leftWays, rightWays] : [rightWays, leftWays];
  const way = (before ? [...first, ...second] : first).find(open);
  if (way === undefined) {
    // Beside it they walk on to its end.
    if (before) turnRound(walk, person);
    return Infinity;
  }
  person.detour = true;
  const left = way - aside;
  const step = Math.min(Math.abs(left), person.speed * dt) * Math.sign(left);
  person.dodgeX -= dz * step;
  person.dodgeZ += dx * step;
  const past = aside <= block.left + CAR_GAP || aside >= block.right - CAR_GAP;
  return past ? Infinity : Math.max(0, block.from - along);
}

/**
 * REQ-080: so many paths without length, or missing ones, somebody passes in one step. Where there
 * is nothing else they would look for the next one for ever.
 */
const MOST_POINTS = 8;

/** REQ-087: true while somebody lets their dog sniff. Starts the pause when it is time for it. */
function rests(walk: WalkGraph, person: Pedestrian, dt: number): boolean {
  if (person.resting === 0) {
    if (person.cycle < CYCLE || gaitOf(person, nearCrossing(walk, person)) !== "pause")
      return false;
    person.resting = PAUSE_SECONDS;
    person.cycle = 0;
  }
  person.resting = Math.max(0, person.resting - dt);
  return true;
}

/** How fast somebody walks now (m/s), or jogs with their dog. */
function speedNow(walk: WalkGraph, person: Pedestrian): number {
  person.jogging = person.dog > 0 && gaitOf(person, nearCrossing(walk, person)) === "jog";
  return person.jogging ? JOG_SPEED : person.speed * pace(person);
}

/**
 * REQ-026: true when somebody who has waited so long (s) before a crossing stays at the kerb: at red,
 * and where no light helps while a car is near.
 */
function staysAtKerb(walk: WalkGraph, edge: number, waited: number, world: PedestrianWorld) {
  const light = world.walkLight?.(edge) ?? "off";
  if (light !== "off") return light === "red";
  return waited < MAX_WAIT && carsNear(walk, edge, world);
}

function walkOn(walk: WalkGraph, person: Pedestrian, dt: number, world: PedestrianWorld) {
  if (rests(walk, person, dt)) return;
  if (person.waited > 0) {
    if (staysAtKerb(walk, person.edge, person.waited, world)) {
      person.waited += dt;
      return;
    }
    person.waited = 0;
  }
  const free = walkRound(walk, person, dt, world);
  const way = Math.min(free, speedNow(walk, person) * dt);
  person.t += way;
  if (person.dog > 0) person.cycle = Math.min(CYCLE, person.cycle + way);
  const stride = person.jogging ? JOG_STRIDE : STRIDE;
  person.phase = (person.phase + (way * 2 * Math.PI) / stride) % (2 * Math.PI);
  let length = walk.edges[person.edge]?.length ?? 0;
  let points = 0;
  while (person.t >= length) {
    const vertex = endVertex(walk, person, true);
    const edge = mateEdge(walk, person, vertex) ?? nextEdge(walk, vertex, person, world);
    const rest = person.t - length;
    // Whoever is on the road already goes on over the second half of a crossing, also at red.
    const { walkLight } = world;
    const onRoad =
      walk.edges[person.edge]?.crossing === true &&
      walkLight?.(edge) === "red" &&
      (walkLight.goesOn?.(person.edge, edge) ?? true);
    person.t = length;
    changePath(walk, person, () => {
      person.t = 0;
      person.edge = edge;
      person.forward = walk.edges[edge]?.a === vertex;
    });
    person.t = rest;
    length = walk.edges[edge]?.length ?? 0;
    if (walk.edges[edge]?.crossing && !onRoad && staysAtKerb(walk, edge, 0, world)) {
      person.t = 0;
      person.waited = dt;
      break;
    }
    if (length === 0 && ++points === MOST_POINTS) {
      person.t = 0;
      break;
    }
  }
  person.heading = wayHeading(walk, person);
}

function push(person: Pedestrian, x: number, z: number) {
  person.pushX += x;
  person.pushZ += z;
}

/**
 * Where the person stands relative to the player's car or a thrown car (REQ-039) when it comes
 * at them within the flee range and within `band` m of the line it moves along: with `passing`
 * until its back has passed them, else only while its centre is before them. It returns the direction it moves in, and the person's offset to the
 * left of that line. Undefined when no car is a danger. A danger for their dog is one for them, too.
 */
function threat(
  walk: WalkGraph,
  person: Pedestrian,
  world: PedestrianWorld,
  band: number,
  passing: boolean,
) {
  const { playerCars = [], threats = [] } = world;
  for (const car of playerCars) {
    const danger = threatOf(car, walk, person, band, passing);
    if (danger) return { ...danger, by: "player" as const, who: car.who };
  }
  for (const car of threats) {
    const other = threatOf(car, walk, person, band, passing);
    if (other) return { ...other, by: "other" as const, who: undefined };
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
  const halfLength = car.halfLength ?? CAR_LENGTH / 2;
  const range = fleeRange(car.speed, halfLength);
  const { x, z } = writePose(walk, person, spot);
  // Most people are far away. The dog is not a metre from its walker.
  if (Math.hypot(x - car.x, z - car.z) > range + Math.min(person.dog, 1)) return undefined;
  // The direction the car moves in, and its left (cos h, -sin h) for that direction.
  const sign = Math.sign(car.speed);
  const way = wayAngle(car);
  const fx = Math.sin(way) * sign;
  const fz = Math.cos(way) * sign;
  const behind = passing ? halfLength + PERSON_RADIUS : 0;
  const leftOf = ({ x, z }: Place) => (x - car.x) * fz - (z - car.z) * fx;
  const inDanger = (at: Place) => {
    const [dx, dz] = [at.x - car.x, at.z - car.z];
    if (Math.hypot(dx, dz) > range) return false;
    return dx * fx + dz * fz > -behind && Math.abs(leftOf(at)) <= band + wider;
  };
  if (!inDanger(spot)) {
    if (person.dog === 0) return undefined;
    writeDogHome(walk, person, spot);
    if (!inDanger(spot)) return undefined;
  }
  return { x, z, fx, fz, left: leftOf({ x, z }), wider };
}

/** Starts a jump away from a car that comes at the person; returns whose car it is. */
function scare(walk: WalkGraph, person: Pedestrian, world: PedestrianWorld) {
  const danger = threat(walk, person, world, FLEE_PATH, false);
  if (!danger) return undefined;
  const { x, z, fx, fz, left, wider, by, who } = danger;
  // Away from the line; straight ahead, odd ids jump right and even ids left. Where walls or
  // fences stand on both sides, they stay put: the car pushes them along (keepClear).
  const away = left !== 0 ? Math.sign(left) : person.id % 2 === 1 ? -1 : 1;
  const jumps = [away, -away].map((to) => to * (FLEE_PATH + wider + JUMP_MARGIN) - left);
  const end = (jump: number) => [x + fz * jump, z - fx * jump] as const;
  const isShut = (jump: number) => overFence(world, x, z, ...end(jump));
  const isOpen = (jump: number) => !world.insideFootprint(...end(jump)) && !isShut(jump);
  const open = jumps.filter(isOpen);
  // CR-09: before a fence there may be room for a shorter jump, just out of the way of the car.
  const short = (jump: number) => {
    const to = Math.sign(jump + left);
    return to * Math.max(0, BESIDE_CAR + wider - to * left);
  };
  const jump =
    open.find((one) => !fenced(person, world, x, z, ...end(one))) ??
    open[0] ??
    jumps.filter(isShut).map(short).find(isOpen) ??
    0;
  person.fleeing = FLEE_SECONDS;
  person.resting = 0;
  person.jumpX = (fz * jump) / JUMP_SECONDS;
  person.jumpZ = (-fx * jump) / JUMP_SECONDS;
  return { by, who };
}

/** The people of this step. */
let everybody: readonly Pedestrian[] = [];
/** The place of somebody else. */
const theirs: Pose = { x: 0, z: 0, heading: 0 };

/** True when nobody is so near to a place that they would push somebody away who steps there. */
function hasSpace(walk: WalkGraph, person: Pedestrian, from: Place, to: Place): boolean {
  return everybody.every((other) => {
    if (other === person) return true;
    const { x, z } = writePose(walk, other, theirs);
    const after = Math.hypot(to.x - x, to.z - z);
    return after >= PERSONAL_SPACE || after >= Math.hypot(from.x - x, from.z - z);
  });
}

/**
 * REQ-096: the first way away from the burst, straight or to a side, that leads into no house, not
 * nearer to a lane or to somebody else, through no fence and, with a dog, through no hedge. Without
 * one they stay where they are.
 */
function stepAside(walk: WalkGraph, person: Pedestrian, splash: Splash, world: PedestrianWorld) {
  const { x, z } = writePose(walk, person, spot);
  const { laneRoom = () => LANE_ROOM } = world;
  const [dx, dz] = [x - splash.x, z - splash.z];
  // From a balloon on the head they step to their right.
  const away = Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : person.heading - Math.PI / 2;
  const dog = { x: 0, z: 0 };
  writeDogHome(walk, person, dog);
  const feet = person.dog > 0 ? [{ x, z }, dog] : [{ x, z }];
  const way = [away, away - Math.PI / 2, away + Math.PI / 2]
    .map((angle) => [ASIDE * Math.sin(angle), ASIDE * Math.cos(angle)] as const)
    .find(
      ([wx, wz]) =>
        !world.insideFootprint(x + wx, z + wz) &&
        !fenced(person, world, x, z, x + wx, z + wz) &&
        hasSpace(walk, person, { x, z }, { x: x + wx, z: z + wz }) &&
        feet.every((at) => laneRoom(at.x + wx, at.z + wz) >= laneRoom(at.x, at.z) - 1e-6),
    );
  person.jumpX = (way?.[0] ?? 0) / ASIDE_SECONDS;
  person.jumpZ = (way?.[1] ?? 0) / ASIDE_SECONDS;
}

/** REQ-096: one step of somebody with a mark; true while they stand because of it. */
function shakesOff(
  walk: WalkGraph,
  person: Pedestrian,
  splash: Splash,
  dt: number,
  world: PedestrianWorld,
): boolean {
  // They stand on no crossing: first they get to the other side. Who waits at one stands already.
  const crosses = person.waited === 0 && walk.edges[person.edge]?.crossing === true;
  const starts = !splash.begun && splash.react > 0 && !crosses;
  if (starts) {
    stepAside(walk, person, splash, world);
    person.looking = 0;
    person.greeting = 0;
    person.scolding = 0;
    person.shouts += 1;
    person.shouting = SHOUT_SECONDS;
    person.line = splashRow(splashLine(splash.load, person.id, person.shouts));
    world.onEvent?.({ kind: "splash", id: person.id });
  }
  const before = splash.react;
  if (!starts && !isReacting(splash)) return false;
  const moving = Math.min(dt, Math.max(0, before - (REACT_SECONDS[splash.load] - ASIDE_SECONDS)));
  person.dodgeX += person.jumpX * moving;
  person.dodgeZ += person.jumpZ * moving;
  reacts(splash, dt, "now");
  return true;
}

const facing = (from: Place, to: Place) => Math.atan2(to.x - from.x, to.z - from.z);

/** Starts or stops the reactions of REQ-028; returns true while the person stands still. */
function react(walk: WalkGraph, person: Pedestrian, dt: number, world: PedestrianWorld) {
  const emit = (kind: PedestrianEvent["kind"]) => world.onEvent?.({ kind, id: person.id });
  const { walkers = [], players = [], picnics = [] } = world;
  if (picnics.length === 0) person.sawPicnic = false;
  person.shouting = Math.max(0, person.shouting - dt);
  const from = person.fleeing <= 0 ? scare(walk, person, world) : undefined;
  if (from) {
    person.shouts += 1;
    person.shouting = SHOUT_SECONDS;
    person.line = shoutLine(person.id, person.shouts);
    world.onEvent?.({ kind: "flee", id: person.id, ...from });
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
    person.scolding = 0;
    if (person.splash) reacts(person.splash, dt, "never");
    return true;
  }
  if (person.splash && shakesOff(walk, person, person.splash, dt, world)) return true;
  const fade = person.detour ? 1 : Math.exp(-DODGE_FADE * dt);
  person.dodgeX *= fade;
  person.dodgeZ *= fade;
  const pose = writePose(walk, person, spot);
  if (person.scolding > 0) {
    const player = nearestOf(players, pose);
    if (player) person.heading = facing(pose, player);
    person.scolding = Math.max(0, person.scolding - dt);
    person.looking = 0;
    person.greeting = 0;
    return true;
  }
  const crash = world.crashes?.find(({ x, z }) => Math.hypot(x - pose.x, z - pose.z) <= LOOK_RANGE);
  const picnic = nearestOf(picnics, pose);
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
    person.follows = false;
    person.lookX = target.x;
    person.lookZ = target.z;
    person.greeting = 0;
    emit("look");
  }
  if (person.looking > 0) {
    const player = person.follows ? nearestOf(players, pose) : undefined;
    if (player) {
      person.lookX = player.x;
      person.lookZ = player.z;
    }
    person.heading = facing(pose, { x: person.lookX, z: person.lookZ });
    person.looking = Math.max(0, person.looking - dt);
    return true;
  }
  const walker = nearestOf(walkers, pose);
  const distance = walker ? Math.hypot(walker.x - pose.x, walker.z - pose.z) : Infinity;
  if (distance > GREET_RESET) person.greeted = false;
  if (walker && distance <= GREET_RANGE && !person.greeted) {
    person.greeted = true;
    person.greeting = GREET_SECONDS;
    emit("greet");
  }
  if (person.greeting > 0) {
    if (walker) person.heading = facing(pose, walker);
    person.greeting = Math.max(0, person.greeting - dt);
    return true;
  }
  return false;
}

/** Edge (m) of a grid cell for the neighbour checks: only people in touching cells can be close. */
const CELL = 1;
/** Room (m) for rounding. */
const SPARE = 0.01;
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
let phaseBefore = new Float64Array(0);
let xsBefore = new Float64Array(0);
let zsBefore = new Float64Array(0);
let forwardBefore = new Uint8Array(0);

function makeRoom(count: number) {
  if (links.length >= count) return;
  links = new Int32Array(count);
  xs = new Float64Array(count);
  zs = new Float64Array(count);
  edgesBefore = new Int32Array(count);
  tBefore = new Float64Array(count);
  phaseBefore = new Float64Array(count);
  xsBefore = new Float64Array(count);
  zsBefore = new Float64Array(count);
  forwardBefore = new Uint8Array(count);
}

function hashOf(cx: number, cz: number): number {
  return Math.imul(cx, 73_856_093) ^ Math.imul(cz, 19_349_663);
}

function bucketOf(cx: number, cz: number): number {
  return hashOf(cx, cz) & (BUCKETS - 1);
}

/** The first and the last cell in which somebody can be who is up to `reach` m away. */
const firstCell = (at: number, reach: number) => Math.floor((at - reach - SPARE) / CELL);
const lastCell = (at: number, reach: number) => Math.floor((at + reach + SPARE) / CELL);

/** Pushes the two people apart, who are closer than PERSONAL_SPACE. */
function keepApart(people: readonly Pedestrian[], first: number, second: number) {
  const dx = (xs[first] as number) - (xs[second] as number);
  const dz = (zs[first] as number) - (zs[second] as number);
  const squared = dx * dx + dz * dz;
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
    const x = xs[i] as number;
    const z = zs[i] as number;
    const toX = lastCell(x, PERSONAL_SPACE);
    const toZ = lastCell(z, PERSONAL_SPACE);
    for (let nx = firstCell(x, PERSONAL_SPACE); nx <= toX; nx++) {
      for (let nz = firstCell(z, PERSONAL_SPACE); nz <= toZ; nz++) {
        for (let j = heads[bucketOf(nx, nz)] as number; j >= 0; j = links[j] as number) {
          const ox = xs[j] as number;
          const oz = zs[j] as number;
          const dx = ox - x;
          const dz = oz - z;
          if (dx * dx + dz * dz >= PERSONAL_SPACE * PERSONAL_SPACE) continue;
          // Two of the cells can share a bucket: the cell test counts each neighbour once.
          if (Math.floor(ox / CELL) === nx && Math.floor(oz / CELL) === nz) keepApart(people, j, i);
        }
      }
    }
    const bucket = bucketOf(Math.floor(x / CELL), Math.floor(z / CELL));
    links[i] = heads[bucket] as number;
    heads[bucket] = i;
  }
}

/**
 * Where the person at hand ends their step (REQ-073: worked out once, as most are moved no more).
 * Whatever moves them in the second half of the step writes it again.
 */
const end: Pose = { x: 0, z: 0, heading: 0 };

/** Writes `end` again; true when it is in a building. */
function inBuilding(walk: WalkGraph, person: Pedestrian, world: PedestrianWorld): boolean {
  const { x, z } = writePose(walk, person, end);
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
  writePose(walk, person, end);
}

/** Puts everybody into the grid at their places in xs and zs. */
function fillGrid(count: number) {
  heads.fill(-1);
  for (let i = 0; i < count; i++) {
    const bucket = bucketOf(
      Math.floor((xs[i] as number) / CELL),
      Math.floor((zs[i] as number) / CELL),
    );
    links[i] = heads[bucket] as number;
    heads[bucket] = i;
  }
}

/**
 * True when a step of person i to (x, z) ends too close to somebody. A step away from them is fine.
 * The grid holds the places before the step; nobody has gone farther than a cell since then.
 */
function crowds(i: number, x: number, z: number) {
  const toX = lastCell(x, NO_CLOSER);
  const toZ = lastCell(z, NO_CLOSER);
  for (let nx = firstCell(x, NO_CLOSER); nx <= toX; nx++) {
    for (let nz = firstCell(z, NO_CLOSER); nz <= toZ; nz++) {
      for (let j = heads[bucketOf(nx, nz)] as number; j >= 0; j = links[j] as number) {
        if (j === i) continue;
        const ox = xs[j] as number;
        const oz = zs[j] as number;
        // Most of them are clearly farther away, so they need no exact measure.
        if ((x - ox) ** 2 + (z - oz) ** 2 > (NO_CLOSER + SPARE) ** 2) continue;
        const after = Math.hypot(x - ox, z - oz);
        if (after >= NO_CLOSER) continue;
        if (after < Math.hypot((xs[i] as number) - ox, (zs[i] as number) - oz)) return true;
      }
    }
  }
  return false;
}

const speedOf = ({ speed = 0, vx = 0, vz = 0 }: Solid) =>
  Math.max(Math.abs(speed), Math.hypot(vx, vz));

/** People walk round a slow thing; a fast one they only keep out of, or must get away from it. */
const isSlow = ({ speed = 0, vx = 0, vz = 0 }: Solid) =>
  Math.abs(speed) <= FLEE_SPEED && vx * vx + vz * vz <= FLEE_SPEED * FLEE_SPEED;

/** Puts what people keep out of into the grid, and returns what they must get away from. */
function placeSolids({ boxes, cars }: PedestrianWorld): readonly Solid[] {
  const traffic = cars.filter(
    (car): car is Box & { speed: number } => car.halfLength !== undefined,
  );
  const isFast = (box: Solid) => !isSlow(box);
  placeThings([...[...boxes, ...traffic].filter(isSlow), ...traffic.filter(isFast)]);
  return boxes.filter(isFast);
}

const touches = (x: number, z: number, box: Box) =>
  circleOutOfBox(x, z, PERSON_RADIUS + CAR_GAP - 1e-6, box) !== undefined;

/** Person i is on their path again where they were before this step. */
function goBack(person: Pedestrian, i: number) {
  person.edge = edgesBefore[i] as number;
  person.forward = forwardBefore[i] === 1;
  person.t = tBefore[i] as number;
  person.phase = phaseBefore[i] as number;
}

/** The person stands at (x, z), beside their path if need be. */
function standAt(walk: WalkGraph, person: Pedestrian, x: number, z: number) {
  const now = writePose(walk, person, spot);
  person.dodgeX += x - now.x;
  person.dodgeZ += z - now.z;
}

/** A push that the dodge has taken back is spent: else it grows to its limit and stops working. */
function spendPush(person: Pedestrian) {
  const { pushX, pushZ } = person;
  const against = -(pushX * person.dodgeX + pushZ * person.dodgeZ);
  if (against <= 0) return;
  const spent = Math.min(1, against / (pushX ** 2 + pushZ ** 2));
  person.pushX -= spent * pushX;
  person.pushZ -= spent * pushZ;
  person.dodgeX += spent * pushX;
  person.dodgeZ += spent * pushZ;
}

/**
 * CR-09: a step of person i that leads through a fence does not count, whatever has pushed them. Only
 * their way along the path does, if it is free: so whoever got behind a fence comes to its end.
 */
function keepBehindFence(
  walk: WalkGraph,
  person: Pedestrian,
  i: number,
  dt: number,
  world: PedestrianWorld,
  fast: readonly Solid[],
) {
  const [fromX, fromZ] = [xs[i] as number, zs[i] as number];
  const { x: wishX, z: wishZ } = end;
  if (!overFence(world, fromX, fromZ, wishX, wishZ)) return;
  const { edge, forward, t, phase } = person;
  goBack(person, i);
  const before = writePose(walk, person, spot);
  const [dx, dz] = [wishX - before.x, wishZ - before.z];
  const share = Math.min(1, (FASTEST_MOVE * dt) / Math.hypot(dx, dz));
  const [x, z] = [fromX + dx * share, fromZ + dz * share];
  const blocks = (box: Solid) => touches(x, z, box) && !touches(fromX, fromZ, box);
  const isFree =
    !overFence(world, fromX, fromZ, x, z) &&
    !world.insideFootprint(x, z) &&
    !crowds(i, x, z) &&
    ![...nearTo(x, z, 2), ...fast].some(blocks);
  if (isFree) Object.assign(person, { edge, forward, t, phase });
  standAt(walk, person, isFree ? x : fromX, isFree ? z : fromZ);
  spendPush(person);
  writePose(walk, person, end);
}

/**
 * Ends the step of person i at a place that is not too far away, outside every house and thing,
 * and not too close to somebody else. Without such a place they stay where they were.
 */
function settle(
  walk: WalkGraph,
  person: Pedestrian,
  i: number,
  dt: number,
  world: PedestrianWorld,
) {
  const fromX = xs[i] as number;
  const fromZ = zs[i] as number;
  const { x: wishX, z: wishZ } = end;
  let [x, z] = [wishX, wishZ];
  const near = nearTo(fromX, fromZ, 2);
  const jumps = person.fleeing > 0;
  if (near.length === 0) {
    // The usual case: nothing near, a short step, and nobody else there (no house, see above).
    const far = (x - fromX) ** 2 + (z - fromZ) ** 2 > (FASTEST_MOVE * dt) ** 2;
    if (jumps || (!far && !crowds(i, x, z))) return;
  }
  const under = near.filter((box) => touches(fromX, fromZ, box));
  const shorten = () => {
    const share = (FASTEST_MOVE * dt) / Math.hypot(x - fromX, z - fromZ);
    if (jumps || !(share < 1)) return;
    x = fromX + (x - fromX) * share;
    z = fromZ + (z - fromZ) * share;
  };
  shorten();
  if (world.insideFootprint(x, z)) {
    const [dx, dz] = [x - fromX, z - fromZ];
    for (const turn of ROUND_CORNER) {
      const toX = fromX + dx * Math.cos(turn) + dz * Math.sin(turn);
      const toZ = fromZ + dz * Math.cos(turn) - dx * Math.sin(turn);
      if (world.insideFootprint(toX, toZ)) continue;
      [x, z] = [toX, toZ];
      break;
    }
  }
  for (const box of near) {
    // Somebody whom it has come to lie on goes to the nearest side without a house.
    const exits = under.includes(box) ? circleExits(x, z, PERSON_RADIUS + CAR_GAP, box) : [];
    const out =
      exits.find((exit) => !world.insideFootprint(exit.x, exit.z)) ??
      circleOutOfBox(x, z, PERSON_RADIUS + CAR_GAP, box);
    if (out) ({ x, z } = out);
  }
  shorten();
  const pushed = under.some((box) => speedOf(box) > 0);
  const barred =
    near.some((box) => !under.includes(box) && touches(x, z, box)) ||
    (under.length === 0 && world.insideFootprint(x, z) && !world.insideFootprint(fromX, fromZ)) ||
    (!jumps && !pushed && crowds(i, x, z));
  if (barred) {
    goBack(person, i);
    [x, z] = [fromX, fromZ];
  } else if (person.edge === edgesBefore[i] && person.forward === (forwardBefore[i] === 1)) {
    // What holds them back on their way takes back the way that they have walked in this step.
    const { heading } = person;
    const back = (x - wishX) * Math.sin(heading) + (z - wishZ) * Math.cos(heading);
    const walked = person.t - (tBefore[i] as number);
    person.t -= Math.max(0, Math.min(walked, -back));
  }
  standAt(walk, person, x, z);
  if (barred) spendPush(person);
  writePose(walk, person, end);
}

/** Moves everyone by dt seconds. */
export function stepPedestrians(
  walk: WalkGraph,
  people: readonly Pedestrian[],
  dt: number,
  world: PedestrianWorld,
): void {
  makeRoom(people.length);
  everybody = people;
  const fast = placeSolids(world);
  const fade = Math.exp(-PUSH_FADE * dt);
  for (const [i, person] of people.entries()) {
    if (person.held > HELD_SECONDS) turnRound(walk, person);
    const before = writePose(walk, person, spot);
    xsBefore[i] = before.x;
    zsBefore[i] = before.z;
    edgesBefore[i] = person.edge;
    tBefore[i] = person.t;
    phaseBefore[i] = person.phase;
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
  xs.set(xsBefore);
  zs.set(zsBefore);
  fillGrid(people.length);
  for (const [i, person] of people.entries()) {
    const strength = Math.hypot(person.pushX, person.pushZ);
    if (strength > MAX_PUSH) {
      person.pushX *= MAX_PUSH / strength;
      person.pushZ *= MAX_PUSH / strength;
    }
    leaveBuilding(walk, person, i, world);
    settle(walk, person, i, dt, world);
    for (const box of fast) keepClear(walk, person, box, world);
    keepBehindFence(walk, person, i, dt, world, fast);
    xs[i] = end.x;
    zs[i] = end.z;
    const walked = person.t - (tBefore[i] as number);
    const stands = person.edge === edgesBefore[i] && walked < SLOWEST_WALK * person.speed * dt;
    person.held = stands && pedestrianMoving(person) ? person.held + dt : 0;
  }
}

/**
 * Moves a person who would touch the player's car to just past its nearest side that is not
 * inside a building; where every side is, past the nearest side (REQ-031: never under it), but never
 * past a fence (CR-09).
 */
function keepClear(walk: WalkGraph, person: Pedestrian, box: Box, world: PedestrianWorld) {
  const { x: fromX, z: fromZ } = end;
  const exits = circleExits(fromX, fromZ, PERSON_RADIUS + CAR_GAP, box);
  const near = exits.filter(({ x, z }) => !overFence(world, fromX, fromZ, x, z));
  const [nearest] = near;
  if (!nearest) return;
  const open = near.filter((spot) => !world.insideFootprint(spot.x, spot.z));
  const free = open.find(({ x, z }) => !fenced(person, world, fromX, fromZ, x, z));
  const exit = free ?? open[0] ?? nearest;
  person.dodgeX += exit.x - fromX;
  person.dodgeZ += exit.z - fromZ;
  writePose(walk, person, end);
}
