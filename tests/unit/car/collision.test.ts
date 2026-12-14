// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { createCarCollisionGrid, resolveCarCollision } from "../../../src/car/collision";
import { stepCar } from "../../../src/car/physics";

test("driving into a building stops the car outside its footprint", () => {
  const grid = createCarCollisionGrid([
    [
      [-10, 5],
      [10, 5],
      [10, 9],
      [-10, 9],
    ],
  ]);
  let car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
  for (let frame = 0; frame < 180; frame++) {
    const next = stepCar(car, { throttle: 1, steer: 0, brake: false, handbrake: false });
    car = resolveCarCollision(grid, car, next);
  }
  expect(car.speed).toBe(0);
  expect(car.z + 2.05).toBeLessThanOrEqual(5);
  expect(car.z + 2.05).toBeCloseTo(5, 5);
});

const pose = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };

function rectangle(x: number, z: number, farX: number, farZ: number) {
  return [
    [x, z],
    [farX, z],
    [farX, farZ],
    [x, farZ],
  ] as const;
}

test("filters broad-phase candidates and accepts closed rings in either winding", () => {
  const reversedClosed = [
    [0, 0],
    [0, 4],
    [4, 4],
    [4, 0],
    [0, 0],
  ] as const;
  const grid = createCarCollisionGrid(
    [
      [],
      [
        [0, 0],
        [1, 0],
      ],
      reversedClosed,
      rectangle(50, 50, 60, 60),
    ],
    [{ x: 1, z: 1, radius: 0 }],
    2,
  );
  const free = { ...pose, x: -1, z: 2 };
  expect(resolveCarCollision(grid, pose, free)).toBe(free);
  const nearby = { ...free, x: -0.5 };
  expect(resolveCarCollision(grid, free, nearby)).toEqual({ ...nearby, x: -0.900001 });
  expect(resolveCarCollision(grid, pose, { ...pose, x: 10, z: 10 }).x).toBe(10);
  expect(() => createCarCollisionGrid([], [], 0)).toThrow(RangeError);
  expect(() => createCarCollisionGrid([], [], Number.NaN)).toThrow(RangeError);
});

test("resolves against the boundary of a concave building", () => {
  const grid = createCarCollisionGrid([
    [
      [0, 0],
      [12, 0],
      [12, 4],
      [4, 4],
      [4, 12],
      [0, 12],
    ],
  ]);
  const inNotch = { ...pose, x: 5.2, z: 8 };
  expect(resolveCarCollision(grid, pose, inNotch)).toBe(inNotch);
  const hit = { ...inNotch, x: 4.65 };
  const result = resolveCarCollision(grid, inNotch, hit);
  expect(result.x).toBeCloseTo(4.900001, 12);
  expect(result.z).toBeCloseTo(8, 12);
});

test("a clockwise courtyard stays open within its enclosing footprint", () => {
  const outer = rectangle(0, 0, 20, 20);
  const frontPorch = rectangle(1, 1, 3, 3);
  const courtyard = [...rectangle(4, 4, 16, 16)].reverse();
  const island = rectangle(12, 8, 14, 12);
  const grid = createCarCollisionGrid([frontPorch, outer, courtyard, island]);
  const inside = { ...pose, x: 7, z: 10 };
  expect(resolveCarCollision(grid, pose, inside)).toBe(inside);
  const againstWall = { ...inside, x: 4.5 };
  const wall = resolveCarCollision(grid, inside, againstWall);
  expect(wall.x).toBeCloseTo(4.900001, 12);
  expect(wall.z).toBeCloseTo(10, 12);
  const crossingIsland = { ...inside, x: 11.6 };
  const before = resolveCarCollision(grid, inside, crossingIsland);
  expect(before.x).toBeCloseTo(11.099999, 12);
  expect(before.z).toBeCloseTo(10, 12);
});

test("the rotated footprint rebounds slightly on a fast frontal impact", () => {
  const grid = createCarCollisionGrid([rectangle(5, -10, 7, 10)]);
  const entry = { ...pose, x: 2.8, heading: Math.PI / 2, speed: 10 };
  const impact = { ...entry, x: 3 };
  const result = resolveCarCollision(grid, entry, impact);
  expect(result.x).toBeCloseTo(2.949999, 12);
  expect(result.z).toBeCloseTo(0, 12);
  expect(result.speed).toBeCloseTo(-0.8, 12);
});

test("stops an inward glancing impact and preserves motion away from a wall", () => {
  const grid = createCarCollisionGrid([rectangle(1, -6, 4, 6)]);
  const impact = { ...pose, heading: Math.PI / 4, speed: 2 };
  const result = resolveCarCollision(grid, pose, impact);
  expect(result.x).toBeCloseTo(1 - (0.9 + 2.05) / Math.SQRT2 - 0.000001, 12);
  expect(result.speed).toBe(0);
  expect(resolveCarCollision(grid, pose, { ...impact, speed: -2 }).speed).toBe(-2);
  expect(resolveCarCollision(grid, pose, { ...pose, x: 0.3, speed: 2 }).speed).toBe(2);
});

test("detects circular trunks near corners of the box and ignores a nearby miss", () => {
  const missGrid = createCarCollisionGrid([], [{ x: 1.15, z: 2.3, radius: 0.3 }]);
  expect(resolveCarCollision(missGrid, pose, pose)).toBe(pose);
  const hitGrid = createCarCollisionGrid([], [{ x: 1.1, z: 2.25, radius: 0.3 }]);
  const result = resolveCarCollision(hitGrid, pose, pose);
  const shift = (0.3 - Math.hypot(0.2, 0.2) + 0.000001) / Math.SQRT2;
  expect(result.x).toBeCloseTo(-shift, 12);
  expect(result.z).toBeCloseTo(-shift, 12);
  const rotated = resolveCarCollision(
    createCarCollisionGrid([], [{ x: 2.25, z: -1.1, radius: 0.3 }]),
    pose,
    { ...pose, heading: Math.PI / 2 },
  );
  expect(rotated.x).toBeCloseTo(-shift, 12);
  expect(rotated.z).toBeCloseTo(shift, 12);
});

test("a contained trunk exits through the closest side, including centred ties", () => {
  const centre = createCarCollisionGrid([], [{ x: 0, z: 0, radius: 0.2 }]);
  const sideways = resolveCarCollision(centre, pose, pose);
  expect(sideways.x).toBeCloseTo(-1.100001, 12);
  expect(sideways.z).toBe(0);
  const nose = createCarCollisionGrid([], [{ x: 0, z: -1.9, radius: 0.2 }]);
  expect(resolveCarCollision(nose, pose, pose).z).toBeCloseTo(0.350001, 12);
});

test("a car wider than the gap stops at its previous clear pose", () => {
  const grid = createCarCollisionGrid([rectangle(-3, 0, -0.8, 5), rectangle(0.8, 0, 3, 5)]);
  const previous = { ...pose, z: -2.05, speed: 6 };
  const impact = { ...previous, z: -1.82 };
  expect(resolveCarCollision(grid, previous, impact)).toEqual({ ...previous, speed: 0 });
});

test("uses ring order to keep courtyard holes with their own building", () => {
  const outer = rectangle(0, 0, 20, 20);
  const courtyard = [...rectangle(4, 4, 16, 16)].reverse();
  const overlapping = [
    [2, 2],
    [18, 2],
    [18, 18],
    [14, 18],
    [14, 6],
    [6, 6],
    [6, 18],
    [2, 18],
  ] as const;
  const grid = createCarCollisionGrid([outer, courtyard, overlapping]);
  const clear = { ...pose, x: 10, z: 10 };
  expect(resolveCarCollision(grid, pose, clear)).toBe(clear);
});

test("allows exact corner contact against a diagonal wall", () => {
  const grid = createCarCollisionGrid([
    [
      [-10, 12.95],
      [12.95, -10],
      [12.95, 12.95],
    ],
  ]);
  expect(resolveCarCollision(grid, pose, pose)).toBe(pose);
});

test("allows a car to move between two courtyard walls it only touches", () => {
  const grid = createCarCollisionGrid([
    rectangle(0, 0, 20, 20),
    [...rectangle(9.1, 4, 10.9, 16)].reverse(),
  ]);
  const previous = { ...pose, x: 10, z: 9.9, speed: 6 };
  const touching = { ...previous, z: 10 };
  expect(resolveCarCollision(grid, previous, touching)).toBe(touching);
});
