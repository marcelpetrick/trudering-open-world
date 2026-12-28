// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where the walker can go and how they are put somewhere. The walls, the vehicle and everything
 * else are read in each step, so nobody has to say that a car has moved. Pure.
 */
import { circleExits } from "../cars/collision";
import { LANDING_RANGE, landingSpot } from "../plane/landing";
import type { PogoWorld } from "../pogo/physics";
import type { Breakables, FenceBox } from "../street/breakables";
import {
  clearOfBodies,
  outOfBodies,
  overRailing,
  type BodiesNow,
  type Body,
  type OwnVehicle,
} from "./bodies";
import type { Collider, Point } from "./collision";
import { distanceToCar, isStandable, walkerCollision } from "./mode";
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
  /** CR-09: the fences near a place (breakables.ts); without it no fence stops the walker. */
  readonly fencesNear?: Breakables["fencesNear"];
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

/** True when the straight way between two places goes through a house. */
function throughHouse(from: Point, to: Point, { insideFootprint }: Collider): boolean {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const steps = Math.ceil(Math.hypot(dx, dz) / SQUARE);
  for (let step = 1; step < steps; step++)
    if (insideFootprint(from.x + (dx * step) / steps, from.z + (dz * step) / steps)) return true;
  return false;
}

/** Bodies up to here (m) from the walker decide where they can go. */
const NEAR = 10;

/** Fences up to here (m) from a step can touch the walker, also after a push. */
const FENCES = 1;

/** What a search for a place depends on, in numbers: the places and the bodies near them. */
function searchedFor(places: readonly Point[], solids: readonly Body[]): number[] {
  const [{ x, z }] = places as [Point];
  const near = solids.filter((body) => {
    const reach = NEAR + body.halfLength;
    return Math.abs(body.x - x) < reach && Math.abs(body.z - z) < reach;
  });
  return [
    ...places.flatMap((place) => [place.x, place.z]),
    ...near.flatMap((body) => [body.x, body.z, body.heading, body.halfLength, body.halfWidth]),
  ];
}

/** True when nothing has moved; the rounding of a push is no move. */
const isStill = (now: readonly number[], then: readonly number[]) =>
  now.length === then.length &&
  now.every((value, at) => Math.abs(value - (then[at] as number)) < TOLERANCE);

const isSame = (a: Point, b: Point) => a.x === b.x && a.z === b.z;

/** The world of the walker and the pogo stick. The own vehicle is swept, all others push. */
export function createWalkerWorld(places: WalkerPlaces): PogoWorld {
  const { collider, contains, heightAt, vehicle, bodiesNow, observe } = places;
  const { fencesNear = () => [] } = places;
  /** The fences that reach higher than `above` (m), as things in the way. */
  const fencesAt = ({ x, z }: Point, reach: number, above: number) =>
    fencesNear(x, z, reach)
      .filter(({ height }: FenceBox) => height > above)
      .map((fence): Body => ({ ...fence, speed: 0 }));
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
   * is free and leads away, and the straight way there crosses no house. Only when there is none
   * does it cross one, but never a railing or a fence. Without any place they stay clear of the
   * walls. `near` are the solids round them, `all` those of the whole search.
   */
  function searchPlace(
    before: Point,
    atWall: Point,
    pushed: Point,
    near: readonly Body[],
    all: () => readonly Body[],
  ): Point {
    let solids = near;
    const isFree = (x: number, z: number) =>
      contains(x, z) &&
      !collider.insideFootprint(x, z) &&
      clearOfBodies({ x, z }, RADIUS, solids) &&
      collider.clearance(x, z, RADIUS) >= RADIUS - TOLERANCE;
    const crossesRailing = (to: Point) => overRailing(before, to, solids);
    // Whoever is in a house already has to come out of it.
    const starts = collider.insideFootprint(before.x, before.z);
    const crossesHouse = (to: Point) => !starts && throughHouse(before, to, collider);
    const isClear = (to: Point) => !crossesRailing(to) && !crossesHouse(to);
    // While the walker gets on, there is no need to look for a way. A long push leaves what is near.
    const getsOn = Math.hypot(pushed.x - before.x, pushed.z - before.z) > NOWHERE;
    const isShort = Math.hypot(pushed.x - atWall.x, pushed.z - atWall.z) < NEAR - RADIUS;
    if (getsOn && isShort && isFree(pushed.x, pushed.z) && isClear(pushed)) return pushed;
    solids = all();
    const touched = solids.filter((body) => !clearOfBodies(atWall, RADIUS, [body]));
    const heading = touched[0]?.heading ?? 0;
    // The end of a long body may be far away: the nearest place is a better one then.
    const distance = ({ x, z }: Point) => Math.hypot(x - atWall.x, z - atWall.z);
    const exits = touched
      .flatMap((body) => circleExits(atWall.x, atWall.z, RADIUS, body))
      .filter((exit) => distance(exit) < WAY_OUT)
      .sort((a, b) => distance(a) - distance(b));
    function nearest(canGo: (to: Point) => boolean): Point | undefined {
      const isGood = (x: number, z: number) =>
        isFree(x, z) && canGo({ x, z }) && leadsAway({ x, z }, heading, isFree);
      return (
        [pushed, before, ...exits].find((place) => isGood(place.x, place.z)) ??
        landingSpot(atWall, isGood)
      );
    }
    return (
      nearest(isClear) ??
      nearest((to) => !crossesRailing(to)) ??
      (crossesRailing(atWall) ? before : atWall)
    );
  }

  let found: { of: readonly number[]; place: Point } = { of: [], place: { x: 0, z: 0 } };

  /** The place of the last step while the walker and the bodies near them have not moved. */
  function freePlace(before: Point, atWall: Point, pushed: Point, above: number): Point {
    const bodies = bodiesNow({ without: ["people", "walker", "picnic"] });
    const near = [...bodies, ...fencesAt(atWall, NEAR, above)];
    const of = searchedFor([before, atWall, pushed], near);
    if (!isStill(of, found.of)) {
      const all = () => [...bodies, ...fencesAt(atWall, LANDING_RANGE + 2 * WAY_OUT, above)];
      found = { of, place: searchPlace(before, atWall, pushed, near, all) };
    }
    return found.place;
  }

  /** Where the walker was put beside a body or a house: the way there is no speed of theirs. */
  let hop: Point | undefined;

  function resolve(prevX: number, prevZ: number, x: number, z: number, above: number): Point {
    const before = { x: prevX, z: prevZ };
    const stands = hop?.x === prevX && hop.z === prevZ;
    hop = undefined;
    const atWall = stands ? around()(prevX, prevZ, prevX, prevZ) : around()(prevX, prevZ, x, z);
    // People make way by themselves, and the player may walk over the own blanket.
    const bodies = [
      ...bodiesNow({ without: ["vehicle", "people", "walker", "picnic"] }),
      ...fencesAt(atWall, FENCES, above),
    ];
    const pushed = outOfBodies(atWall, RADIUS, bodies);
    const { car, spec } = vehicle();
    if (
      pushed === atWall &&
      !collider.insideFootprint(atWall.x, atWall.z) &&
      distanceToCar(atWall, car, spec) >= RADIUS - TOLERANCE
    )
      return atWall;
    const place = freePlace(before, atWall, pushed, above);
    if (!isSame(place, pushed) && !isSame(place, before)) hop = place;
    return place;
  }
  return {
    heightAt,
    resolve: (prevX, prevZ, x, z, above = 0) =>
      limitWalker((...way) => resolve(...way, above), contains)(prevX, prevZ, x, z),
  };
}

/** CR-09: where somebody on foot can be put, and from where. */
export interface Footing {
  /** True where nobody of this radius touches a fence or a railing. */
  readonly isClear: (x: number, z: number, radius?: number) => boolean;
  /**
   * True where somebody of this radius has room, in the area and beside houses, trunks, fences and
   * railings; `toFence` is the room to the last two.
   */
  readonly hasRoom: (x: number, z: number, radius: number, toFence?: number) => boolean;
  /** True where the player has room. */
  readonly canStand: (x: number, z: number) => boolean;
  /** The same, with no fence and no railing on the straight way from `from`. */
  readonly canReach: (from: Point) => (x: number, z: number) => boolean;
}

export function createFooting({
  collider,
  contains,
  fencesNear,
  railings,
}: Pick<WalkerPlaces, "collider" | "contains"> &
  Pick<Breakables, "fencesNear" | "railings">): Footing {
  const barriers = ({ x, z }: Point, reach: number) => [...railings(), ...fencesNear(x, z, reach)];
  const isClear: Footing["isClear"] = (x, z, radius = RADIUS) =>
    clearOfBodies({ x, z }, radius, barriers({ x, z }, radius));
  const hasRoom: Footing["hasRoom"] = (x, z, radius, toFence = radius) =>
    contains(x, z) && isStandable(collider, x, z, radius) && isClear(x, z, toFence);
  const canStand: Footing["canStand"] = (x, z) => hasRoom(x, z, RADIUS);
  return {
    ...{ isClear, hasRoom, canStand },
    canReach: (from) => (x, z) => {
      const way = Math.hypot(x - from.x, z - from.z);
      return canStand(x, z) && !overRailing(from, { x, z }, barriers(from, way + RADIUS));
    },
  };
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
