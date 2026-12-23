// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-039: stops a thrown car at houses, walls, trunks and posts. It sweeps the footprint of
 * the car through the car collision grid, as the player's car (collision.ts). At a post it also
 * names the contact point, so the post can be knocked over (REQ-041).
 */
import { collideCar, type CarCollisionGrid, type VehicleBody } from "./collision";
import type { CarState } from "./physics";

interface Pose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

type XZ = readonly [number, number];

/** The free centre before the obstacle, the normal towards the car, and a post's contact point. */
interface Stop {
  readonly x: number;
  readonly z: number;
  readonly normal: XZ;
  readonly post?: XZ;
}

const state = ({ x, z, heading }: Pose): CarState => ({ x, z, heading, speed: 0, steerAngle: 0 });

/**
 * The wall test of a flight (FlightWorld.wall). `grid` gives the current grid, because a post
 * that breaks leaves it. Returns the free place before the obstacle and the normal towards the
 * car, or undefined when nothing is in the way. `body` is the car; the red car without it.
 */
export function gridWall(grid: () => CarCollisionGrid, body?: VehicleBody) {
  return (from: Pose, to: Pose): Stop | undefined => {
    const result = collideCar(grid(), state(from), state(to), undefined, 0, body);
    const { contact } = result;
    if (!contact) return undefined;
    const freed = { x: result.car.x, z: result.car.z, normal: contact.normal };
    return contact.kind === "post" ? { ...freed, post: contact.point } : freed;
  };
}
