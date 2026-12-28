// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-087: who walks a dog, when they stop for it or jog with it, and which paths they take (A-87).
 * The start code holds these rules, so that people and traffic are the same whether the picture of the
 * dogs (street/dogs.ts) has loaded or not. They draw no random number of the crowd. Pure.
 * NpcOptions.fenceBetween turns them on.
 */
import { createRng, mixSeed } from "../rng";
import type { FenceBetween } from "../street/fenceBetween";
import type { Pose, WalkGraph } from "./graph";
import type { Pedestrian } from "./pedestrians";

/** None, German shepherd, poodle, Chihuahua. */
export type Dog = 0 | 1 | 2 | 3;
export const DOG_NAMES = ["none", "shepherd", "poodle", "chihuahua"] as const;
const BREEDS = [1, 2, 3] as const;

/** One in so many of the people who start alone has a dog, and at most this share of the crowd. */
const ONE_IN = 4;
const MOST_SHARE = 0.2;
/** The places for dogs in a crowd of at most `target` people. */
export const dogPlaces = (target: number): number => Math.ceil(MOST_SHARE * target);

/**
 * The rhythm by the metres walked since the last pause: walk, jog, walk, and then a pause. It takes
 * about 64 s.
 */
const JOG_FROM = 20;
const JOG_TO = 40;
export const CYCLE = 90;
export const PAUSE_SECONDS = 4;
/** m/s */
export const JOG_SPEED = 2.6;
/** Nobody stops or jogs on a crossing or closer (m) before one. */
export const CROSSING_ROOM = 5;

/** The place of the dog: so far (m) to the left of its walker and behind them. */
export const HOME_LEFT = 0.45;
export const HOME_BACK = 0.35;
/** The dog as an obstacle for cars (m). */
export const DOG_RADIUS = 0.25;
/**
 * A path is closed when a fence crosses its middle or a line so far (m) beside it. Ties
 * across the path, each TIE m, find a fence that runs along between two of these lines.
 */
const LINES = [0, 0.3, -0.3, 0.6, -0.6];
const HALF_WIDTH = 0.6;
const TIE = 1;

/** The numbers of a person, from the seed of their clothes. */
const numbersOf = (look: number) => createRng(mixSeed(87, look));

/**
 * The dog of a new person: the breed that is the rarest among the living ones, so that three dogs
 * already show all breeds. Equally rare ones go by hash.
 */
export function dogOf(look: number, alone: boolean, living: readonly Dog[]): Dog {
  const numbers = numbersOf(look);
  if (!alone || numbers.int(ONE_IN) !== 0) return 0;
  const count = (breed: Dog) => living.filter((one) => one === breed).length;
  const least = Math.min(...BREEDS.map(count));
  const rare = BREEDS.filter((breed) => count(breed) === least);
  return rare[numbers.int(rare.length)] as Dog;
}

/** Where in the rhythm a person starts (m). */
export const cycleOf = (look: number): number => numbersOf(look ^ 1).range(0, CYCLE);

/** Writes the place of the dog of somebody at `pose`, who walks along its heading. */
export function dogHome({ x, z, heading }: Pose, out: { x: number; z: number }): void {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  out.x = x + HOME_LEFT * cos - HOME_BACK * sin;
  out.z = z - HOME_LEFT * sin - HOME_BACK * cos;
}

/** The way (m) from each vertex to the nearest crossing, as far as it is below CROSSING_ROOM. */
const crossingWays = new WeakMap<WalkGraph, Float64Array>();

function waysToCrossing(walk: WalkGraph): Float64Array {
  const known = crossingWays.get(walk);
  if (known) return known;
  const ways = new Float64Array(walk.xs.length).fill(Infinity);
  for (const { a, b, crossing } of walk.edges) if (crossing) ways[a] = ways[b] = 0;
  const short = walk.edges.filter(({ crossing, length }) => !crossing && length < CROSSING_ROOM);
  for (let changed = true; changed;) {
    changed = false;
    for (const { a, b, length } of short) {
      const [atA, atB] = [ways[a] as number, ways[b] as number];
      if (atA > atB + length) ways[a] = atB + length;
      else if (atB > atA + length) ways[b] = atA + length;
      else continue;
      changed = true;
    }
  }
  crossingWays.set(walk, ways);
  return ways;
}

/** True on a crossing and less than CROSSING_ROOM m before one. */
export function nearCrossing(walk: WalkGraph, { edge, forward, t }: Pedestrian): boolean {
  const path = walk.edges[edge];
  if (!path || path.crossing) return true;
  const ahead = waysToCrossing(walk)[forward ? path.b : path.a] as number;
  return path.length - t + ahead < CROSSING_ROOM;
}

/** What somebody with a dog does now by the rhythm. The pause waits for a place that allows it. */
export function gaitOf(
  { dog, cycle, detour }: Pick<Pedestrian, "dog" | "cycle" | "detour">,
  atCrossing: boolean,
): "walk" | "pause" | "jog" {
  if (dog === 0 || detour || atCrossing) return "walk";
  if (cycle >= CYCLE) return "pause";
  return cycle >= JOG_FROM && cycle < JOG_TO ? "jog" : "walk";
}

/**
 * Tells which paths are closed: by a fence for everybody (CR-09), by a hedge for people with a dog. A
 * path is looked at when the first of them comes to it, and the answer is kept: a fence that breaks
 * later changes no way.
 */
export function createClosedPaths(walk: WalkGraph, fenceBetween: FenceBetween) {
  const known = { dog: new Map<number, boolean>(), alone: new Map<number, boolean>() };
  function look(edge: number, only: "fence" | undefined): boolean {
    const { a, b, length } = walk.edges[edge] as WalkGraph["edges"][number];
    const [ax, az] = [walk.xs[a] as number, walk.zs[a] as number];
    const [toX, toZ] = [(walk.xs[b] as number) - ax, (walk.zs[b] as number) - az];
    const [ux, uz] = length > 0 ? [toX / length, toZ / length] : [0, 0];
    const crossed = (from: number, side: number, to: number, other: number) =>
      fenceBetween(
        ax + ux * from - uz * side,
        az + uz * from + ux * side,
        ax + ux * to - uz * other,
        az + uz * to + ux * other,
        "built",
        only,
      );
    if (LINES.some((side) => crossed(0, side, length, side))) return true;
    for (let at = 0; at < length; at += TIE) {
      if (crossed(at, -HALF_WIDTH, at, HALF_WIDTH)) return true;
    }
    return false;
  }
  return (edge: number, withDog: boolean): boolean => {
    const answers = withDog ? known.dog : known.alone;
    const answer = answers.get(edge) ?? look(edge, withDog ? undefined : "fence");
    answers.set(edge, answer);
    return answer;
  };
}
