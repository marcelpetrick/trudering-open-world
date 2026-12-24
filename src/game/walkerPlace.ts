// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Where the walker can go and how they are put somewhere. The walls, the vehicle and everything
 * else are read in each step, so nobody has to say that a car has moved. Pure.
 */
import { outOfBodies, type BodiesNow, type OwnVehicle } from "./bodies";
import type { Collider } from "./collision";
import { walkerCollision } from "./mode";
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

  const resolve: WalkerWorld["resolve"] = (prevX, prevZ, x, z) => {
    // People make way by themselves, and the player may walk over the own blanket.
    const bodies = bodiesNow({ without: ["vehicle", "people", "walker", "picnic"] });
    return outOfBodies(around()(prevX, prevZ, x, z), RADIUS, bodies);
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
