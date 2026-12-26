// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: what a thrown car runs into. It sweeps its own footprint through the car collision grid
 * (as gridWall does for the parked cars). A post is left to the rule of REQ-041; anything else that
 * a car can break gives way to a thrown car by the same limits (A-57): fences, hedges, trees,
 * street furniture and parked cars.
 */
import type { Breaks } from "../car/breakThrough";
import { collideCar, type CarCollisionGrid } from "../car/collision";
import type { CarState } from "../car/physics";
import { CAR_LENGTH, CAR_WIDTH } from "../car/spec";
import type { Body, FlightWorld, Pose2 } from "../cars/flight";

const state = ({ x, z, heading }: Pose2): CarState => ({ x, z, heading, speed: 0, steerAngle: 0 });

/**
 * The wall test of a flight. `grid` gives the current grid, because what breaks leaves it.
 * With `groundAt` a thing knows how high above the ground it was hit (REQ-076).
 * A pose without a size stands for a usual car. `breaks` breaks an obstacle, shows it and sounds it, or lets it hold.
 */
export function wreckGrid(
  grid: () => CarCollisionGrid,
  breaks?: Breaks,
  groundAt?: FlightWorld["groundAt"],
): NonNullable<FlightWorld["wall"]> {
  return (from, to) => {
    const { halfLength = CAR_LENGTH / 2, halfWidth = CAR_WIDTH / 2 } = to;
    const size = { length: 2 * halfLength, width: 2 * halfWidth, crushes: false };
    const move = collideCar(grid(), state(from), state(to), undefined, 0, size);
    const { car, contact, obstacle } = move;
    if (!contact) return undefined;
    const { normal, point } = contact;
    const freed = { x: car.x, z: car.z, normal };
    if (contact.kind === "post") return { ...freed, post: point };
    if (!breaks) return freed;
    const strike = (body: Body, impactSpeed: number) => {
      const { vx, vy, vz, mass, time } = body;
      const y = body.y - body.halfHeight;
      const above = groundAt ? Math.max(0, y - groundAt(body.x, body.z)) : 0;
      const flight = { y, climb: vy, above, top: above, seconds: time, length: 0 };
      const moving = { ...car, heading: Math.atan2(vx, vz), speed: Math.hypot(vx, vz), flight };
      return breaks(obstacle, { ...contact, impactSpeed }, moving, 1, { mass, width: size.width });
    };
    return { ...freed, point, strike };
  };
}
