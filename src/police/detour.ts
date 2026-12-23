// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The way of the police car (REQ-051) off its lane: round a queue, over the sidewalk or into a
 * yard. The search tries short pieces that the car can really drive, forwards and in reverse,
 * each straight or on a circle, and goes on from the most promising one (hybrid A*, Dolgov and
 * others, 2008). What is promising comes from a coarse grid that is flooded from the goal first,
 * so the car does not search long behind a wall. A step does a small share of the work. Pure.
 */
import type { Pose } from "../npc/graph";
import { createQueue } from "./route";
import { POLICE } from "./rules";
import { brakeSpeed, pursue, wrapAngle, type Drive, type Motion } from "./steer";

/** A place on the way, and whether the car gets there in reverse. */
export interface TrailNode extends Pose {
  readonly back: boolean;
}

type Spot = DetourTask["target"];

export interface DetourTask {
  readonly start: Pose;
  /** The place to get to, and how close the car has to get. */
  readonly target: { readonly x: number; readonly z: number };
  readonly reach: number;
  /** True for the headings that count at the target. */
  readonly faces: (heading: number) => boolean;
  /** True when the car fits at a pose with `margin` metres around it. */
  readonly free: (pose: Pose, margin: number) => boolean;
  /** True when something narrow fits all along a straight line. */
  readonly open: (from: Spot, to: Spot) => boolean;
  /** What a metre costs at a place: 1 on the street, more beside it. */
  readonly price: (x: number, z: number) => number;
}

/** Length of a piece and the curves it can have (1/m). */
const PIECE = 2;
const TIGHT = 1 / POLICE.detourRadius;
const FORWARD = [0, TIGHT / 2, -TIGHT / 2, TIGHT, -TIGHT];
const REVERSE = [0, TIGHT, -TIGHT];
/** A metre in reverse costs this many forwards, and each change of the gear this many metres. */
const REVERSE_PRICE = 2;
const GEAR_PRICE = 4;
/** The distance left counts more than the way so far: a good way soon, not the best one late. */
const HASTE = 2.5;
/** Two places in the same square metre and in the same of 24 directions are one. */
const DIRECTIONS = 24;
const SPAN = 512;
/** Near the start the car may stand close to a wall, so there each piece is tested more closely. */
const START = 4;
const CLOSELY = [0.05, 0.1, 0.25, 0.5, 1];
const LOOSELY = [1];

/** Side of a square of the flood, and the share of its way that a car needs round the corners. */
const SQUARE = 1.5;
const STRAIGHT = 0.8;
/** The flood goes on this far (m) behind the start, and a square that it missed costs this much. */
const BEHIND = 15;
const MISSED = 30;

/** The way left from each square to the target, round the walls: a flood from the target. */
function createFlood({ start, target, reach, open }: DetourTask) {
  const steps = new Map<number, number>();
  const squares: { x: number; z: number; step: number }[] = [];
  const keyOf = (x: number, z: number) => (x + SPAN) * 2 * SPAN + z + SPAN;
  const at = (x: number, z: number) => ({ x: target.x + x * SQUARE, z: target.z + z * SQUARE });
  const add = (x: number, z: number, step: number) => {
    steps.set(keyOf(x, z), step);
    squares.push({ x, z, step });
  };
  const first = Math.floor(reach / SQUARE);
  for (let x = -first; x <= first; x++) {
    for (let z = -first; z <= first; z++) if (Math.hypot(x, z) * SQUARE <= reach) add(x, z, 0);
  }
  const home = {
    x: Math.round((start.x - target.x) / SQUARE),
    z: Math.round((start.z - target.z) / SQUARE),
  };
  let next = 0;
  let last = Infinity;
  return {
    /** Floods up to `count` squares; true once it is done. */
    run(count: number): boolean {
      for (let i = 0; i < count; i++) {
        if (next >= POLICE.floodSquares) return true;
        const square = squares[next++];
        if (!square || square.step > last) return true;
        const { x, z, step } = square;
        if (Math.abs(x - home.x) <= 1 && Math.abs(z - home.z) <= 1) {
          last = Math.min(last, step + BEHIND / SQUARE);
        }
        for (const [nx, nz] of [
          [x + 1, z],
          [x - 1, z],
          [x, z + 1],
          [x, z - 1],
        ] as const) {
          if (steps.has(keyOf(nx, nz)) || !open(at(x, z), at(nx, nz))) continue;
          add(nx, nz, step + 1);
        }
      }
      return false;
    },
    /** True when the flood came to the start. */
    get found(): boolean {
      return last < Infinity;
    },
    left(x: number, z: number): number {
      const direct = Math.hypot(target.x - x, target.z - z);
      const column = Math.round((x - target.x) / SQUARE);
      const step = steps.get(keyOf(column, Math.round((z - target.z) / SQUARE)));
      return step === undefined ? direct + MISSED : Math.max(direct, step * SQUARE * STRAIGHT);
    },
  };
}

interface Place extends TrailNode {
  readonly cost: number;
  readonly from: number;
}

export function createDetour(task: DetourTask) {
  const { start, target, reach, faces, free, price } = task;
  const flood = createFlood(task);
  let flooded = false;
  const startMargin = free(start, POLICE.detourMargin) ? POLICE.detourMargin : 0;
  const places: Place[] = [{ ...start, back: false, cost: 0, from: -1 }];
  const open = createQueue();
  const done = new Set<number>();
  const cheapest = new Map<number, number>();
  const keyOf = ({ x, z, heading }: Pose) => {
    const turn = Math.round((heading / (2 * Math.PI)) * DIRECTIONS + DIRECTIONS) % DIRECTIONS;
    const column = Math.round(x - start.x) + SPAN;
    const row = Math.round(z - start.z) + SPAN;
    return (column * 2 * SPAN + row) * DIRECTIONS + turn;
  };
  open.push(0, 0);

  function wayTo(index: number): TrailNode[] {
    const way: TrailNode[] = [];
    for (let at = index; at >= 0; at = (places[at] as Place).from) {
      const { x, z, heading, back } = places[at] as Place;
      way.push({ x, z, heading, back });
    }
    return way.reverse();
  }

  /** Adds the place at the end of a piece, when the car fits there and no cheaper way is known. */
  function extend(from: number, curve: number, back: boolean) {
    const place = places[from] as Place;
    const length = back ? -PIECE : PIECE;
    const poseAt = (share: number) => {
      const turn = curve * length * share;
      return {
        x: place.x + Math.sin(place.heading + turn / 2) * length * share,
        z: place.z + Math.cos(place.heading + turn / 2) * length * share,
        heading: wrapAngle(place.heading + turn),
      };
    };
    const pose = poseAt(1);
    const key = keyOf(pose);
    if (done.has(key)) return;
    const gear = from > 0 && back !== place.back ? GEAR_PRICE : 0;
    const way = PIECE * price(pose.x, pose.z) * (back ? REVERSE_PRICE : 1);
    const cost = place.cost + way + gear;
    if (cost >= (cheapest.get(key) ?? Infinity)) return;
    const near = place.cost < START;
    const margin = near ? startMargin : POLICE.detourMargin;
    if (!(near ? CLOSELY : LOOSELY).every((share) => free(poseAt(share), margin))) return;
    cheapest.set(key, cost);
    const left = flood.left(pose.x, pose.z);
    open.push(places.push({ ...pose, back, cost, from }) - 1, cost + HASTE * left);
  }

  return {
    /** Does a share of the work. The way, "none" without one, or undefined: go on. */
    look(): readonly TrailNode[] | "none" | undefined {
      if (!flooded) {
        flooded = flood.run(POLICE.floodShare);
        return flooded && !flood.found ? "none" : undefined;
      }
      for (let i = 0; i < POLICE.detourShare; i++) {
        const item = open.pop();
        if (!item || done.size >= POLICE.detourPlaces) return "none";
        const place = places[item.ref] as Place;
        const key = keyOf(place);
        if (done.has(key)) continue;
        done.add(key);
        const away = Math.hypot(target.x - place.x, target.z - place.z);
        if (away <= reach && faces(place.heading)) return wayTo(item.ref);
        for (const curve of FORWARD) extend(item.ref, curve, false);
        for (const curve of REVERSE) extend(item.ref, curve, true);
      }
      return undefined;
    },
  };
}

export type Detour = ReturnType<typeof createDetour>;

/** A found way, and the piece of it that the car is on: from place `at` to the next one. */
export interface Trail {
  readonly nodes: readonly TrailNode[];
  readonly at: number;
}

/** What the car does on a trail; undefined at its end or when it has lost it. */
export interface TrailPlan {
  readonly at: number;
  readonly drive: Drive;
  /** The places ahead, with the way to each, as far as the car needs to stop. */
  readonly ahead: readonly { readonly pose: Pose; readonly way: number }[];
}

/** So close (m) to the end of a piece the car goes on to the next one. */
const PIECE_END = 0.15;
/** Farther aside (m) than this the car has lost the trail. */
const LOST = 1.5;

/** How far along the piece a -> b a car is, in metres, how far aside, and the length left. */
function onPiece(a: Pose, b: Pose, car: Pose) {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const ux = (b.x - a.x) / length;
  const uz = (b.z - a.z) / length;
  const along = (car.x - a.x) * ux + (car.z - a.z) * uz;
  const aside = Math.abs((car.x - a.x) * uz - (car.z - a.z) * ux);
  return { left: length - along, aside };
}

/** Steers along a trail: `endSpeed` is the speed at its last place. */
export function followTrail(trail: Trail, car: Motion, endSpeed: number): TrailPlan | undefined {
  const { nodes } = trail;
  const nodeAt = (index: number) => nodes[index] as TrailNode;
  let { at } = trail;
  let piece = { left: 0, aside: 0 };
  for (; at < nodes.length - 1; at++) {
    piece = onPiece(nodeAt(at), nodeAt(at + 1), car);
    if (piece.left > PIECE_END) break;
  }
  if (at >= nodes.length - 1 || piece.aside > LOST) return undefined;
  const { back } = nodeAt(at + 1);
  const wanted = 2 + POLICE.detourAim * Math.abs(car.speed);
  const stop = 2 + car.speed ** 2 / POLICE.braking;
  const ahead: { pose: Pose; way: number }[] = [];
  let speed: number = back ? POLICE.crawlSpeed : POLICE.detourSpeed;
  let way = piece.left;
  let aim: Pose | undefined;
  let last = at + 1;
  for (; ; last++) {
    const pose = nodeAt(last);
    if (way >= wanted) aim ??= pose;
    if (way <= stop + PIECE) ahead.push({ pose, way });
    const next = nodes[last + 1];
    // The car stops where it changes the gear.
    if (next?.back !== back) {
      speed = Math.min(speed, brakeSpeed(way, next ? 0 : endSpeed));
      break;
    }
    const turn = Math.abs(wrapAngle(next.heading - pose.heading)) / PIECE;
    speed = Math.min(speed, brakeSpeed(way, Math.sqrt(POLICE.cornering / Math.max(turn, 1e-6))));
    way += PIECE;
  }
  // Behind the end the car aims at the straight line on from there.
  const end = nodeAt(last);
  const beyond = (back ? -1 : 1) * (wanted - way);
  aim ??= {
    x: end.x + Math.sin(end.heading) * beyond,
    z: end.z + Math.cos(end.heading) * beyond,
    heading: end.heading,
  };
  if (!back) return { at, drive: pursue(car, aim, speed), ahead };
  // In reverse the tail leads: the same circle, driven backwards.
  const tail = pursue({ ...car, heading: car.heading + Math.PI }, aim, speed);
  return { at, drive: { speed: -tail.speed, curve: -tail.curve }, ahead };
}
