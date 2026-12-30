// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-087: the dogs of the people who walk one. A dog only follows: it pushes nobody, stops no car and
 * draws no random number, so the people are the same with and without this part (dogWalkers.ts). It
 * takes the way of its walker, never one through a house, a fence or a car. Pure; the picture is in
 * dogModel.ts.
 */
import { circleExits, circleOutOfBox, type Box } from "../../cars/collision";
import type { FenceBetween } from "../../street/fenceBetween";
import { DOG_RADIUS, HOME_BACK, HOME_LEFT, type Dog } from "../dogWalkers";
import type { WalkGraph } from "../graph";
import { SHOULDER_HEIGHT } from "../look";
import {
  legSwing,
  pedestrianMoving,
  pedestrianPose,
  wayHeading,
  writeDogHome,
  type Pedestrian,
} from "../pedestrians";

export type Breed = Exclude<Dog, 0>;
export type DogState = "follow" | "sniff" | "sit" | "fright" | "loose";

export interface XZ {
  readonly x: number;
  readonly z: number;
}
export interface XYZ extends XZ {
  readonly y: number;
}

/** What is around the dogs in a step. */
export interface DogWorld {
  insideFootprint(x: number, z: number): boolean;
  readonly fenceBetween: FenceBetween;
  /** The vehicles, driving and parked, and what lies on the street. */
  readonly boxes: readonly Box[];
  /** The cameras, and whether one of them sees a place: no dog appears in view (REQ-026). */
  readonly eyes: readonly XZ[];
  canSee(x: number, z: number): boolean;
}

/** The walker as far as the leash needs them. */
export interface Holder extends XZ {
  readonly heading: number;
  /** The swing of the left arm (rad), as the figure is drawn (npc/index.ts). */
  readonly arm: number;
}

/** A dog as it is now. */
export interface DogView extends XZ {
  readonly id: number;
  readonly breed: Breed;
  /** The seed of its coat. */
  readonly look: number;
  readonly heading: number;
  readonly state: DogState;
  /** The gait cycle, and how far the legs swing (rad). */
  readonly phase: number;
  readonly swing: number;
  /** How far it has sat down, and its head has gone to the ground: 0 to 1. */
  readonly sit: number;
  readonly sniff: number;
  /** True once it may be drawn. */
  readonly shown: boolean;
  readonly holder: Holder;
}

/** The leash (m), at its longest. */
export const LEASH = 1.4;
/** Where the dog goes when there is no room beside the walker: so far (m) behind them. */
const BEHIND = 0.9;
/** In fright it is so far (m) from its walker, on the side away from the car. */
const COVER = 0.5;
/** On its own it runs so far (m) from a car, the farthest place first that is open. */
const ASIDE = [0.9, 0.6, 0.3, 0.15];
/** It keeps this far (m) from its walker while it goes round them. */
const ROUND = 0.42;
/** The way of the walker: a point each TRAIL_STEP m. */
const TRAIL_POINTS = 16;
const TRAIL_STEP = 0.15;
/** Faster than its walker by this (m/s) for each metre that it is away from its place, and at most. */
const CATCH_UP = 4;
const FASTEST = 6;
const FRIGHT_SPEED = 11;
/** Room (m) between a dog and a car. */
const GAP = 0.05;
/** Seconds that the walker stands until the dog sits down. */
const SIT_AFTER = 2;
/** Dogs appear farther than this (m) from the camera or out of view. */
export const APPEAR = 80;
/** A dog that has been loose for so long (s) comes back when nobody looks. */
const LOST_SECONDS = 10;
const LONGEST_STEP = 1 / 30;
/** It turns at most this fast (rad/s), and sits down or lowers its head at this rate (1/s). */
const TURN = 9;
const EASE = 5;
/** The way is tested for houses and cars each so many metres. */
const SAMPLE = 0.25;
/** The metres per gait cycle of each breed. */
const STRIDES = { 1: 0.85, 2: 0.6, 3: 0.28 } as const;
/** The swing of the legs (rad) at a walk and at a jog, and the speeds (m/s) for them. */
const WALK = { swing: 0.5, speed: 1.3 };
const JOG = { swing: 0.8, speed: 2.6 };
/** The upper arm swings with this share of the legs, against the left one (npc/index.ts). */
const ARM_SHARE = -0.8;

/** The collar of each breed while it stands: its height and how far it is before the middle (m). */
export const COLLARS = { 1: [0.65, 0.29], 2: [0.5, 0.14], 3: [0.21, 0.1] } as const;
/** The left hand hangs so far (m) beside the walker, and below the shoulder. */
const HAND_LEFT = 0.245;
const ARM_LENGTH = 0.62;
/** Half the width and half the depth (m) of the walker with their legs; the leash goes round them. */
const BODY_X = 0.2;
const BODY_Z = 0.24;

interface Follower {
  id: number;
  breed: Breed;
  look: number;
  x: number;
  z: number;
  heading: number;
  state: DogState;
  phase: number;
  swing: number;
  sit: number;
  sniff: number;
  shown: boolean;
  holder: { x: number; z: number; heading: number; arm: number };
  /** The way of the walker, the newest point last. */
  trail: XZ[];
  /** True while a fence is between them. */
  cut: boolean;
  /** Seconds that the walker has stood, and that the dog has been loose. */
  stood: number;
  away: number;
}

const apart = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
/** The place so many metres from `from` towards `to`, at most there. */
function towards(from: XZ, to: XZ, way: number): XZ {
  const distance = apart(from, to);
  if (distance <= way) return { x: to.x, z: to.z };
  const share = way / distance;
  return { x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share };
}
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const isIn = ({ x, z }: XZ, boxes: readonly Box[]) =>
  boxes.some((box) => circleOutOfBox(x, z, DOG_RADIUS, box) !== undefined);

/** True when a dog may stand there. */
const mayStand = (at: XZ, world: DogWorld, boxes: readonly Box[]) =>
  !world.insideFootprint(at.x, at.z) && !isIn(at, boxes);

/** True when no fence, no house and no car is on the straight way between two places. */
function isOpen(from: XZ, to: XZ, world: DogWorld, boxes: readonly Box[]): boolean {
  if (world.fenceBetween(from.x, from.z, to.x, to.z, "standing")) return false;
  const pieces = Math.max(1, Math.ceil(apart(from, to) / SAMPLE));
  for (let i = 1; i <= pieces; i++) {
    const share = i / pieces;
    const at = { x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share };
    if (!mayStand(at, world, boxes)) return false;
  }
  return true;
}

/**
 * The place `back` m behind the walker, who is at `end`, on their way there, and the unit direction of
 * that way.
 */
function onTrail(
  trail: readonly XZ[],
  end: XZ,
  back: number,
): XZ & { readonly dx: number; readonly dz: number } {
  let left = back;
  let to = end;
  for (let i = trail.length; i > 0; i--) {
    const from = trail[i - 1] as XZ;
    const length = apart(from, to);
    if (length < left && i > 1) {
      left -= length;
      to = from;
      continue;
    }
    const [dx, dz] = length > 0 ? [(to.x - from.x) / length, (to.z - from.z) / length] : [0, 0];
    const way = Math.min(left, length);
    return { x: to.x - dx * way, z: to.z - dz * way, dx, dz };
  }
  return { x: end.x, z: end.z, dx: 0, dz: 0 };
}

/** The first place on the way round the walker, when they stand in the way; else the end of it. */
function roundWalker(dog: XZ, to: XZ, walker: XZ): XZ {
  const [dx, dz] = [to.x - dog.x, to.z - dog.z];
  const squared = dx * dx + dz * dz;
  const share = squared > 0 ? ((walker.x - dog.x) * dx + (walker.z - dog.z) * dz) / squared : 0;
  if (share <= 0 || share >= 1) return to;
  const length = Math.sqrt(squared);
  // How far the walker is to the left of the way.
  const left = ((walker.x - dog.x) * dz - (walker.z - dog.z) * dx) / length;
  if (Math.abs(left) >= ROUND) return to;
  const side = left > 0 ? -1 : 1;
  const wide = side * (ROUND + 0.1);
  return { x: walker.x + (dz / length) * wide, z: walker.z - (dx / length) * wide };
}

export function createDogs(walk: WalkGraph) {
  const dogs = new Map<number, Follower>();
  const home = { x: 0, z: 0 };
  /**
   * Three numbers for each box of this step: its place, and from which distance (m) a dog need not think
   * of it. So each dog reads numbers, and not a hundred objects (REQ-073).
   */
  let places = new Float64Array(0);
  /** The boxes near the dog at hand; each step of a dog fills the list again. */
  const near: Box[] = [];

  function placeBoxes(boxes: readonly Box[]) {
    if (places.length < 3 * boxes.length) places = new Float64Array(6 * boxes.length);
    let at = 0;
    for (const { x, z, halfLength, halfWidth } of boxes) {
      places[at++] = x;
      places[at++] = z;
      places[at++] = halfLength + halfWidth + 3;
    }
  }

  function findNear({ x, z }: XZ, boxes: readonly Box[]) {
    near.length = 0;
    for (let i = 0; i < boxes.length; i++) {
      const dx = (places[3 * i] as number) - x;
      const dz = (places[3 * i + 1] as number) - z;
      const reach = places[3 * i + 2] as number;
      // Nearly all of them are farther away along one axis alone.
      if (Math.abs(dx) >= reach || Math.abs(dz) >= reach) continue;
      if (Math.hypot(dx, dz) < reach) near.push(boxes[i] as Box);
    }
  }

  /** A new dog at its place, with the way of its walker behind them as far as that is open. */
  function appear(person: Pedestrian, world: DogWorld): Follower {
    const pose = pedestrianPose(walk, person);
    writeDogHome(walk, person, home);
    const heading = wayHeading(walk, person);
    const [dx, dz] = [Math.sin(heading), Math.cos(heading)];
    const trail: XZ[] = [{ x: pose.x, z: pose.z }];
    for (let back = TRAIL_STEP; back <= BEHIND + TRAIL_STEP; back += TRAIL_STEP) {
      const at = { x: pose.x - dx * back, z: pose.z - dz * back };
      if (!isOpen(trail[0] as XZ, at, world, world.boxes)) break;
      trail.unshift(at);
    }
    const free = isOpen(pose, home, world, world.boxes);
    const at = free ? home : onTrail(trail.slice(0, -1), pose, BEHIND);
    return {
      ...{ id: person.id, breed: person.dog as Breed, look: person.look, x: at.x, z: at.z },
      ...{ heading, state: "follow", phase: 0, swing: 0, sit: 0, sniff: 0 },
      ...{ shown: false, holder: { x: pose.x, z: pose.z, heading: pose.heading, arm: 0 } },
      ...{ trail, cut: false, stood: 0, away: 0 },
    };
  }

  /** The best place for the dog that is open from its walker; undefined without one. */
  function wishOf(
    { holder: walker, trail }: Follower,
    person: Pedestrian,
    world: DogWorld,
    boxes: readonly Box[],
  ): XZ | undefined {
    const jump = person.fleeing > 0 ? Math.hypot(person.jumpX, person.jumpZ) : 0;
    if (jump > 0) {
      const share = COVER / jump;
      const cover = { x: walker.x + person.jumpX * share, z: walker.z + person.jumpZ * share };
      if (isOpen(walker, cover, world, boxes)) return cover;
    }
    const beside = onTrail(trail, walker, HOME_BACK);
    // The left of (dx, dz) is (dz, -dx).
    const left = {
      x: beside.x + beside.dz * HOME_LEFT,
      z: beside.z - beside.dx * HOME_LEFT,
    };
    if (isOpen(walker, left, world, boxes)) return left;
    const behind = onTrail(trail, walker, BEHIND);
    return isOpen(walker, behind, world, boxes) ? behind : undefined;
  }

  /** Where the dog goes on its side of a fence, while its walker is on the other one. */
  function waysAlone(
    dog: Follower,
    person: Pedestrian,
    world: DogWorld,
    boxes: readonly Box[],
  ): XZ[] {
    if (person.fleeing > 0) {
      // Away from the car as far as there is room.
      const jump = Math.hypot(person.jumpX, person.jumpZ) || 1;
      const [dx, dz] = [person.jumpX / jump, person.jumpZ / jump];
      return ASIDE.map((way) => ({ x: dog.x + dx * way, z: dog.z + dz * way }));
    }
    // The walker drifts back to their path, and the dog waits for them there.
    writeDogHome(walk, person, home);
    const [offX, offZ] = [person.dodgeX + person.pushX, person.dodgeZ + person.pushZ];
    const back = { x: dog.holder.x - offX, z: dog.holder.z - offZ };
    const place = { x: home.x - offX, z: home.z - offZ };
    return isOpen(back, place, world, boxes) ? [place, back] : [back];
  }

  /** Moves the dog by one step towards the best place that it can reach. */
  function follow(
    dog: Follower,
    person: Pedestrian,
    dt: number,
    pace: number,
    world: DogWorld,
    boxes: readonly Box[],
  ) {
    const { holder: walker, trail } = dog;
    const mayGo = (at: XZ) => isOpen(dog, at, world, boxes);
    const wish = wishOf(dog, person, world, boxes);
    const goal =
      wish && mayGo(wish)
        ? wish
        : ((dog.cut ? waysAlone(dog, person, world, boxes).find(mayGo) : undefined) ??
          trail.findLast(mayGo));
    if (!goal) return;
    const next = roundWalker(dog, goal, walker);
    // Mostly the walker is not in the way: then this is the way that is open.
    const to = next === goal || mayGo(next) ? next : goal;
    const most = person.fleeing > 0 ? FRIGHT_SPEED : FASTEST;
    const speed = person.fleeing > 0 ? most : Math.min(most, pace + CATCH_UP * apart(dog, goal));
    Object.assign(dog, towards(dog, to, speed * dt));
  }

  /** Keeps the dog off the feet of its walker, who may turn towards it at a corner. */
  function makeWay(dog: Follower, world: DogWorld, boxes: readonly Box[]) {
    const { holder: walker } = dog;
    const distance = apart(dog, walker);
    if (distance >= ROUND || distance === 0) return;
    const share = ROUND / distance;
    const at = {
      x: walker.x + (dog.x - walker.x) * share,
      z: walker.z + (dog.z - walker.z) * share,
    };
    if (isOpen(dog, at, world, boxes)) Object.assign(dog, at);
  }

  /**
   * Sets a dog that a car would touch beside it, if possible on its side of a fence. Before the car it
   * would be pushed along.
   */
  function keepClear(dog: Follower, world: DogWorld, boxes: readonly Box[]) {
    for (const box of boxes) {
      const exits = circleExits(dog.x, dog.z, DOG_RADIUS + GAP, box);
      if (exits.length === 0) continue;
      const [sin, cos] = [Math.sin(box.heading), Math.cos(box.heading)];
      const along = (at: XZ) => Math.abs((at.x - dog.x) * sin + (at.z - dog.z) * cos) > 1e-9;
      exits.sort((a, b) => Number(along(a)) - Number(along(b)));
      const free = exits.filter((at) => !world.insideFootprint(at.x, at.z));
      const near = free.find((at) => !world.fenceBetween(dog.x, dog.z, at.x, at.z, "standing"));
      Object.assign(dog, near ?? free[0] ?? exits[0]);
    }
  }

  /** The legs, the head and the heading after a step. */
  function animate(dog: Follower, from: XZ, dt: number) {
    const way = apart(from, dog);
    const speed = way / dt;
    const near = 1 - Math.exp(-EASE * dt);
    if (speed > 0.2) {
      const turn = wrap(Math.atan2(dog.x - from.x, dog.z - from.z) - dog.heading);
      dog.heading = wrap(dog.heading + Math.max(-TURN * dt, Math.min(TURN * dt, turn)));
    }
    dog.phase = (dog.phase + (way * 2 * Math.PI) / STRIDES[dog.breed]) % (2 * Math.PI);
    const jog = Math.min(1, Math.max(0, (speed - WALK.speed) / (JOG.speed - WALK.speed)));
    const swing = Math.min(1, speed / WALK.speed) * WALK.swing + jog * (JOG.swing - WALK.swing);
    dog.swing += (swing - dog.swing) * Math.min(1, 2 * near);
    const stands = speed < 0.2;
    dog.sit += (Number(dog.state === "sit" && stands) - dog.sit) * near;
    dog.sniff += (Number(dog.state === "sniff" && stands) - dog.sniff) * near;
  }

  function stateOf(dog: Follower, person: Pedestrian): DogState {
    if (dog.cut || leashLength(dog.holder, collarOf(dog)) > LEASH) return "loose";
    if (person.fleeing > 0) return "fright";
    if (person.resting > 0) return "sniff";
    return dog.stood >= SIT_AFTER ? "sit" : "follow";
  }

  function stepDog(dog: Follower, person: Pedestrian, dt: number, world: DogWorld) {
    const from = { x: dog.x, z: dog.z };
    findNear(dog, world.boxes);
    const { x, z, heading } = pedestrianPose(walk, person);
    const arm = ARM_SHARE * Math.sin(person.phase) * legSwing(person);
    const pace = apart(dog.holder, { x, z }) / dt;
    dog.holder = { x, z, heading, arm };
    follow(dog, person, dt, pace, world, near);
    makeWay(dog, world, near);
    keepClear(dog, world, near);
    if (apart(dog.trail.at(-1) as XZ, dog.holder) >= TRAIL_STEP) {
      dog.trail.push({ x, z });
      if (dog.trail.length > TRAIL_POINTS) dog.trail.shift();
    }
    dog.stood = pedestrianMoving(person) ? 0 : dog.stood + dt;
    dog.cut = world.fenceBetween(x, z, dog.x, dog.z, "standing");
    dog.state = stateOf(dog, person);
    dog.away = dog.state === "loose" ? dog.away + dt : 0;
    animate(dog, from, dt);
  }

  const unseen = (at: XZ, world: DogWorld) =>
    world.eyes.every((eye) => apart(at, eye) > APPEAR) || !world.canSee(at.x, at.z);

  return {
    /** Follows the people by `seconds`. Call it after the people have moved. */
    step(seconds: number, people: readonly Pedestrian[], world: DogWorld) {
      const steps = Math.max(1, Math.ceil(seconds / LONGEST_STEP - 1e-9));
      const here = new Set<number>();
      placeBoxes(world.boxes);
      for (const person of people) {
        if (person.dog === 0) continue;
        here.add(person.id);
        let dog = dogs.get(person.id);
        // One that has lost its walker for good comes back when nobody looks.
        if (!dog || (dog.away > LOST_SECONDS && unseen(dog, world))) {
          dog = appear(person, world);
          dogs.set(person.id, dog);
        }
        for (let i = 0; i < steps; i++)
          if (seconds > 0) stepDog(dog, person, seconds / steps, world);
        dog.shown ||= unseen(dog, world);
      }
      for (const id of dogs.keys()) if (!here.has(id)) dogs.delete(id);
    },
    get all(): readonly DogView[] {
      return [...dogs.values()];
    },
  };
}

/** A place that turns with somebody: `x` to their left, `z` ahead. */
function inWorld(
  { x, z, heading }: Pick<Holder, "x" | "z" | "heading">,
  left: number,
  ahead: number,
): XZ {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return { x: x + left * cos + ahead * sin, z: z - left * sin + ahead * cos };
}

/** The left hand of the walker; `y` is the height above their feet. */
export function handOf(holder: Holder): XYZ {
  const { arm } = holder;
  const place = inWorld(holder, HAND_LEFT, -ARM_LENGTH * Math.sin(arm));
  return { ...place, y: SHOULDER_HEIGHT - ARM_LENGTH * Math.cos(arm) };
}

/** Touching the body is not through it. */
const INSIDE_X = BODY_X - 1e-6;
const INSIDE_Z = BODY_Z - 1e-6;
/** The part of a way from `from` to `to` (0 to 1) that is in the body. */
const part = { from: 0, to: 1 };

/** Leaves of the part what is less than `inside` from 0 along one axis; false when that is nothing. */
function clip(start: number, end: number, inside: number): boolean {
  const way = end - start;
  if (way === 0) return Math.abs(start) < inside;
  const one = (-inside - start) / way;
  const other = (inside - start) / way;
  part.from = Math.max(part.from, Math.min(one, other));
  part.to = Math.min(part.to, Math.max(one, other));
  return part.from < part.to;
}

/** True when the straight way from a to b leads through the body, which is a rectangle about 0. */
function throughBody(a: XZ, b: XZ): boolean {
  part.from = 0;
  part.to = 1;
  return clip(a.x, b.x, INSIDE_X) && clip(a.z, b.z, INSIDE_Z);
}

/** The corners of the body from the left hand on: round the front, and round the back. */
const AROUND = [BODY_Z, -BODY_Z].map((z): readonly XZ[] => [
  { x: BODY_X, z },
  { x: -BODY_X, z },
  { x: -BODY_X, z: -z },
]);
/** All ways round it that begin at a corner beside the hand, or at the next one. */
const ROUND_BODY: readonly (readonly XZ[])[] = AROUND.flatMap((way) =>
  [
    [0, 1],
    [0, 2],
    [1, 2],
    [1, 3],
  ].map(([a, b]) => way.slice(a, b)),
);

/** The length (m) of the way from a to b by these corners. */
function wayLength(a: XZ, corners: readonly XZ[], b: XZ): number {
  let length = 0;
  let at = a;
  for (const corner of corners) {
    length += apart(at, corner);
    at = corner;
  }
  return length + apart(at, b);
}

/** True when the way from a to b by these corners leads nowhere through the body. */
function isRound(a: XZ, corners: readonly XZ[], b: XZ): boolean {
  let at = a;
  for (const corner of corners) {
    if (throughBody(at, corner)) return false;
    at = corner;
  }
  return !throughBody(at, b);
}

/**
 * The corners of the walker, none to two, round which the leash runs from the hand to the collar, so
 * that it never goes through them.
 */
export function leashBends(holder: Holder, collar: XZ): XZ[] {
  const { x, z, heading } = holder;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const [offX, offZ] = [collar.x - x, collar.z - z];
  const hand = { x: HAND_LEFT, z: -ARM_LENGTH * Math.sin(holder.arm) };
  const end = { x: offX * cos - offZ * sin, z: offX * sin + offZ * cos };
  // Most dogs are on the side of the hand, and no way is shorter than the straight one.
  if (!throughBody(hand, end)) return [];
  let best: readonly XZ[] = [];
  let shortest = Infinity;
  for (const corners of ROUND_BODY) {
    const length = wayLength(hand, corners, end);
    if (length >= shortest || !isRound(hand, corners, end)) continue;
    best = corners;
    shortest = length;
  }
  // A dog that stands on the feet of its walker has no way round them.
  return best.map((at) => inWorld(holder, at.x, at.z));
}

/** The way of the leash on the ground, from below the hand to below the collar, and its length (m). */
export function leashLength(holder: Holder, collar: XYZ): number {
  const hand = handOf(holder);
  const way = wayLength(hand, leashBends(holder, collar), collar);
  return Math.hypot(way, hand.y - collar.y);
}

/** Where the collar of a dog that stands is. */
export function collarOf(dog: Pick<DogView, "x" | "z" | "heading" | "breed">): XYZ {
  const [y, ahead] = COLLARS[dog.breed];
  return { ...inWorld(dog, 0, ahead), y };
}
