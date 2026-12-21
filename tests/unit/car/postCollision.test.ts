// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import {
  collideCar,
  createCarCollisionGrid,
  POST_KEEP,
  withoutPost,
  withPosts,
} from "../../../src/car/collision";

const car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
const drive = (speed: number) =>
  [
    { ...car, z: 2, speed },
    { ...car, z: 2 + speed / 60, speed },
  ] as const;

test("REQ-041 a post slows the car less than a tree: it keeps part of its speed", () => {
  expect(POST_KEEP).toBe(0.6);
  const speed = 30 / 3.6;
  const post = withPosts(createCarCollisionGrid([]), [{ x: 0, z: 4.1, radius: 0.04 }]);
  const tree = createCarCollisionGrid([], [{ x: 0, z: 4.1, radius: 0.04 }]);
  const hitPost = collideCar(post, ...drive(speed));
  const hitTree = collideCar(tree, ...drive(speed));
  expect(hitPost.contact?.kind).toBe("post");
  expect(hitTree.contact?.kind).toBe("tree");
  expect(hitPost.car.speed).toBeCloseTo(speed * POST_KEEP, 12);
  expect(hitTree.car.speed).toBeCloseTo(-0.08 * speed, 12);
  // A slow push keeps the same share; resting against the post decays the speed.
  expect(collideCar(post, ...drive(1)).car.speed).toBeCloseTo(POST_KEEP, 12);
});

test("REQ-041 a broken post leaves the grid; the rest stays and the old grid is unchanged", () => {
  const grid = withPosts(createCarCollisionGrid([], [{ x: 3, z: 4.5, radius: 0.25 }]), [
    { x: 0, z: 4.1, radius: 0.04 },
    { x: 0.5, z: 4.3, radius: 0.04 },
  ]);
  const cleared = withoutPost(grid, 0, 4.1);
  expect(collideCar(grid, ...drive(30)).contact?.point).toEqual([0, 4.1 - 0.04]);
  // The second post now meets the car first.
  expect(collideCar(cleared, ...drive(30)).contact?.point).toEqual([0.5, 4.3 - 0.04]);
  expect(collideCar(grid, ...drive(30)).contact?.point).toEqual([0, 4.1 - 0.04]);
  const open = withoutPost(cleared, 0.5, 4.3);
  expect(collideCar(open, ...drive(30)).contact).toBeUndefined();
  // The tree beside them is no post and stays.
  expect(withoutPost(open, 3, 4.5)).toBe(open);
  const beside = { ...car, x: 3, z: 2, speed: 8 };
  expect(collideCar(open, beside, { ...beside, z: 2.4 }).contact?.kind).toBe("tree");
  expect(withoutPost(grid, 40, 40)).toBe(grid);
});
