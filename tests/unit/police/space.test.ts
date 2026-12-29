// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051: the police car has room beside a round thing up to its corner, whether it is a post of
// the map or a person.
import { expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { clearOfBoxes, clearOfWalls } from "../../../src/police/space";

const RADIUS = 0.3;
const SIZE = { long: 2, wide: 1 };
/** Turned by 90 degrees: 2 m to each side along x, and 1 m along z. */
const POSE = { x: 10, z: 20, heading: Math.PI / 2 };

it.each([
  ["before the front", 2.29, 0, false],
  ["farther before it", 2.31, 0, true],
  ["beside the door", 0, 1.29, false],
  ["farther beside it", 0, 1.31, true],
  ["at the corner", 2.21, 1.21, false],
  // Within reach of both sides, but 0.31 m from the corner.
  ["farther at the corner", 2.22, 1.22, true],
])("a round thing %s", (_name, dx, dz, clear) => {
  const [x, z] = [POSE.x + dx, POSE.z + dz];
  const grid = createCarCollisionGrid([], [{ x, z, radius: RADIUS }]);
  const person = { x, z, heading: 0, halfLength: RADIUS, halfWidth: RADIUS, round: true } as const;
  expect(clearOfWalls(grid, POSE, 0, SIZE)).toBe(clear);
  expect(clearOfBoxes([person], POSE, 0, SIZE)).toBe(clear);
});
