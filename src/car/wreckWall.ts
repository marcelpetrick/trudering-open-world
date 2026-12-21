// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-039: stops a thrown car at houses, walls, trunks and posts. It sweeps the footprint of
 * the car through the car collision grid, as the player's car (collision.ts).
 */
import { collideCar, type CarCollisionGrid } from "./collision";
import type { CarState } from "./physics";

interface Pose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

const state = ({ x, z, heading }: Pose): CarState => ({ x, z, heading, speed: 0, steerAngle: 0 });

/**
 * The wall test of a flight (FlightWorld.wall). `grid` gives the current grid, because a post
 * that breaks leaves it. Returns the free place before the obstacle and the normal towards the
 * car, or undefined when nothing is in the way.
 */
export function gridWall(grid: () => CarCollisionGrid) {
  return (from: Pose, to: Pose) => {
    const result = collideCar(grid(), state(from), state(to));
    if (!result.contact) return undefined;
    return { x: result.car.x, z: result.car.z, normal: result.contact.normal };
  };
}
