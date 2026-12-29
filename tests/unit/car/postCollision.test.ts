// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import {
  collideCar,
  createCarCollisionGrid,
  withPosts,
  type CarCollisionGrid,
} from "../../../src/car/collision";
import { POST_KEEP } from "../../../src/cars/collision";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";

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

const breakable = (grid: CarCollisionGrid) =>
  createBreakables({ grid, street: emptyStreetLife(), trees: [], groundAt: () => 0 });

test("REQ-041 a broken post leaves the grid; the rest stays and the first grid is unchanged", () => {
  const grid = withPosts(createCarCollisionGrid([], [{ x: 3, z: 4.5, radius: 0.25 }]), [
    { x: 0, z: 4.1, radius: 0.04 },
    { x: 0.5, z: 4.3, radius: 0.04 },
  ]);
  const field = breakable(grid);
  expect(field.hasPost(0, 4.1)).toBe(true);
  field.dropPost(0, 4.1);
  expect(field.hasPost(0, 4.1)).toBe(false);
  expect(field.hasPost(0.5, 4.3)).toBe(true);
  // The second post now meets the car first.
  expect(collideCar(field.grid, ...drive(30)).contact?.point).toEqual([0.5, 4.3 - 0.04]);
  expect(collideCar(grid, ...drive(30)).contact?.point).toEqual([0, 4.1 - 0.04]);
  field.dropPost(0.5, 4.3);
  expect(collideCar(field.grid, ...drive(30)).contact).toBeUndefined();
  // The tree beside them is no post and stays, and where no post stands nothing changes.
  const { grid: open } = field;
  expect(field.hasPost(3, 4.5)).toBe(false);
  field.dropPost(3, 4.5);
  field.dropPost(40, 40);
  expect(field.grid).toBe(open);
  const beside = { ...car, x: 3, z: 2, speed: 8 };
  expect(collideCar(open, beside, { ...beside, z: 2.4 }).contact?.kind).toBe("tree");
});

test("REQ-059 a move without an obstacle meets what stands behind it, and only for that move", () => {
  const grid = withPosts(createCarCollisionGrid([], [{ x: 0, z: 4.2, radius: 0.1 }]), [
    { x: 0, z: 4.1, radius: 0.04 },
  ]);
  const [from, to] = drive(30);
  const first = collideCar(grid, from, to);
  expect(first.contact?.kind).toBe("post");
  const behind = collideCar(grid, from, to, undefined, 0, undefined, first.obstacle);
  expect(behind.contact).toMatchObject({ kind: "tree", point: [0, 4.2 - 0.1] });
  expect(collideCar(grid, from, to).contact?.kind).toBe("post");
});

/** A map that counts how often somebody walks through all of its cells. */
class CountedMap<K, V> extends Map<K, V> {
  walks = 0;
  override [Symbol.iterator]() {
    this.walks += 1;
    return super[Symbol.iterator]();
  }
}

test("REQ-059 pushing against a post never walks through the whole map", () => {
  const posts = withPosts(createCarCollisionGrid([]), [{ x: 0, z: 4.1, radius: 0.04 }]);
  const cells = new CountedMap(posts.cells);
  const grid = { ...posts, cells };
  cells.walks = 0;
  const spawn = { x: 0, z: 1.5, heading: 0 };
  const input = { throttle: 1, steer: 0, brake: false, handbrake: false } as const;
  let session = newCarSession(spawn);
  let kinds = 0;
  for (let step = 0; step < 120; step++) {
    const next = stepCarSession(session, input, grid, { spawn, breaks: () => undefined });
    session = next.session;
    kinds += session.damage.contacts.size;
  }
  expect(kinds).toBeGreaterThan(60);
  expect(session.car.z).toBeLessThan(4.1);
  expect(cells.walks).toBe(0);
});

test("REQ-041 a post that breaks changes only its own cells", () => {
  const grid = withPosts(createCarCollisionGrid([]), [
    { x: 0, z: 4.1, radius: 0.04 },
    { x: 90, z: 4.1, radius: 0.04 },
  ]);
  const field = breakable(grid);
  const { cells } = field.grid;
  const before = field.grid;
  field.dropPost(0, 4.1);
  // The same map in a new grid object: the police look things up per grid (space.ts).
  expect(field.grid.cells).toBe(cells);
  expect(field.grid).not.toBe(before);
  expect(cells.get("7,0")).toHaveLength(1);
});
