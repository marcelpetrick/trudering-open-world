// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where the walker can go and how they are put somewhere. The walls, the vehicle and everything
 * else are read in each step, so nobody has to say that a car has moved. Pure.
 */
import { circleExits } from "../npc/collision";
import { landingSpot } from "../plane/landing";
import { clearOfBodies, outOfBodies, type BodiesNow, type OwnVehicle } from "./bodies";
import type { Collider, Point } from "./collision";
import { distanceToCar, walkerCollision } from "./mode";
import {
  RADIUS,
  blendWalker,
  limitWalker,
  spawnWalker,
  type WalkerState,
  type WalkerWorld,
} from "./walker";
import type { ContainsPoint } from "./worldArea";

export interface WalkerPlaces {
  readonly collider: Collider;
  readonly contains: ContainsPoint;
  readonly heightAt: WalkerWorld["heightAt"];
  /** The vehicle of the player as it is now. */
  readonly vehicle: () => OwnVehicle;
  readonly bodiesNow: BodiesNow;
  /** Scene tests record each contact (see walkerCollision). */
  readonly observe?: Parameters<typeof walkerCollision>[3];
}

/** Rounding that a place at a wall may have (m), as in the collider. */
const TOLERANCE = 1e-6;
/** A step shorter than this (m) gets nowhere. */
const NOWHERE = 1e-3;
/** From a place with a way out the walker gets this far (m); the way is looked for in squares. */
const WAY_OUT = 3;
const SQUARE = 0.1;

/**
 * True when a walker gets away from a place. It goes straight on first, so in the open it asks for
 * few places; it always ends, because it asks for each square within reach only once.
 */
function leadsAway(from: Point, heading: number, isFree: (x: number, z: number) => boolean) {
  const [sin, cos] = [Math.sin(heading) * SQUARE, Math.cos(heading) * SQUARE];
  const seen = new Set<string>();
  const open: [along: number, aside: number][] = [[0, 0]];
  for (let at = open.pop(); at; at = open.pop()) {
    const [along, aside] = at;
    const key = at.join();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isFree(from.x + along * sin + aside * cos, from.z + along * cos - aside * sin)) continue;
    if (Math.hypot(along, aside) * SQUARE >= WAY_OUT) return true;
    open.push([along, aside - 1], [along, aside + 1], [along - 1, aside], [along + 1, aside]);
  }
  return false;
}

/** The world of the walker and the pogo stick. The own vehicle is swept, all others push. */
export function createWalkerWorld(places: WalkerPlaces): WalkerWorld {
  const { collider, contains, heightAt, vehicle, bodiesNow, observe } = places;
  let last: { of: OwnVehicle; resolve: WalkerWorld["resolve"] } | undefined;

  /** The collision with the walls and the vehicle; made again only when the vehicle has changed. */
  function around(): WalkerWorld["resolve"] {
    const of = vehicle();
    if (last?.of.car !== of.car || last.of.spec !== of.spec)
      last = { of, resolve: walkerCollision(collider, of.car, RADIUS, observe, of.spec) };
    return last.resolve;
  }

  /**
   * Where the walker stands when a body pushes them, or when they are in a wall already (REQ-080):
   * where the push ends, else where they were, else beside the body, else the nearest place. Each
   * is free and leads away. When there is none, they stay clear of the walls.
   */
  function freePlace(before: Point, atWall: Point, pushed: Point): Point {
    const solids = bodiesNow({ without: ["people", "walker", "picnic"] });
    const isFree = (x: number, z: number) =>
      contains(x, z) &&
      !collider.insideFootprint(x, z) &&
      clearOfBodies({ x, z }, RADIUS, solids) &&
      collider.clearance(x, z, RADIUS) >= RADIUS - TOLERANCE;
    const touched = solids.filter((body) => !clearOfBodies(atWall, RADIUS, [body]));
    const heading = touched[0]?.heading ?? 0;
    const isGood = (x: number, z: number) => leadsAway({ x, z }, heading, isFree);
    // While the walker gets on, there is no need to look for a way.
    const getsOn = Math.hypot(pushed.x - before.x, pushed.z - before.z) > NOWHERE;
    if (getsOn && isFree(pushed.x, pushed.z)) return pushed;
    const exits = touched.flatMap((body) => circleExits(atWall.x, atWall.z, RADIUS, body));
    return (
      [pushed, before, ...exits].find((place) => isGood(place.x, place.z)) ??
      landingSpot(atWall, isGood) ??
      atWall
    );
  }

  /** Where the walker was put beside a body or a house: the way there is no speed of theirs. */
  let hop: Point | undefined;

  const resolve: WalkerWorld["resolve"] = (prevX, prevZ, x, z) => {
    const stands = hop?.x === prevX && hop.z === prevZ;
    hop = undefined;
    const atWall = stands ? around()(prevX, prevZ, prevX, prevZ) : around()(prevX, prevZ, x, z);
    // People make way by themselves, and the player may walk over the own blanket.
    const bodies = bodiesNow({ without: ["vehicle", "people", "walker", "picnic"] });
    const pushed = outOfBodies(atWall, RADIUS, bodies);
    const { car, spec } = vehicle();
    if (
      pushed === atWall &&
      !collider.insideFootprint(atWall.x, atWall.z) &&
      distanceToCar(atWall, car, spec) >= RADIUS - TOLERANCE
    )
      return atWall;
    const before = { x: prevX, z: prevZ };
    const place = freePlace(before, atWall, pushed);
    if (place !== pushed && (place.x !== prevX || place.z !== prevZ)) hop = place;
    return place;
  };
  return { resolve: limitWalker(resolve, contains), heightAt };
}

/**
 * The walker who stands at a place from now on, also in the next picture: `frame` is where they are
 * drawn. `y` is their height in the air; without it they stand on the ground.
 */
export function standWalker(
  { x, z }: { readonly x: number; readonly z: number },
  heading: number,
  world: WalkerWorld,
  frame: ReturnType<typeof blendWalker>,
  y = world.heightAt(x, z),
): WalkerState {
  const walker = { ...spawnWalker(x, z, heading, world), y };
  blendWalker(walker, walker, 0, frame);
  return walker;
}
