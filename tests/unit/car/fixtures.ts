// SPDX-License-Identifier: GPL-3.0-or-later
import { collideCar, type CarCollisionGrid } from "../../../src/car/collision";
import type { CarState } from "../../../src/car/physics";

/** The pose after one fixed-step move of the red car, without the contact. */
export function resolveCarCollision(
  grid: CarCollisionGrid,
  previous: CarState,
  proposed: CarState,
): CarState {
  return collideCar(grid, previous, proposed).car;
}
