// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-039: a thrown car stops at the obstacles of the car collision grid.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid, withPosts, withoutPost } from "../../../src/car/collision";
import { gridWall } from "../../../src/car/wreckWall";

describe("gridWall", () => {
  const house = createCarCollisionGrid([
    [
      [-20, 10],
      [20, 10],
      [20, 30],
      [-20, 30],
    ],
  ]);
  it("lets the car move where nothing is in the way", () => {
    const wall = gridWall(() => house);
    expect(wall({ x: 0, z: 0, heading: 0 }, { x: 0, z: 2, heading: 0 })).toBeUndefined();
  });
  it("stops the car in front of a house and gives the normal towards the car", () => {
    const wall = gridWall(() => house);
    const stop = wall({ x: 0, z: 0, heading: 0 }, { x: 0, z: 12, heading: 0 });
    expect(stop?.normal[0]).toBeCloseTo(0, 9);
    expect(stop?.normal[1]).toBeCloseTo(-1, 9);
    expect(stop?.x).toBeCloseTo(0, 9);
    // The front of the car (half its length ahead) touches the house front at z = 10.
    expect(stop?.z).toBeLessThan(10 - 2);
    expect(stop?.z).toBeGreaterThan(10 - 2.5);
  });
  it("names the contact point when the obstacle is a post (REQ-041), and only then", () => {
    const grid = withPosts(createCarCollisionGrid([]), [{ x: 0, z: 6, radius: 0.07 }]);
    const stop = gridWall(() => grid)({ x: 0, z: 0, heading: 0 }, { x: 0, z: 5, heading: 0 });
    expect(stop?.normal[1]).toBeCloseTo(-1, 9);
    expect(stop?.post?.[0]).toBeCloseTo(0, 9);
    // The front of the car touches the rim of the post.
    expect(stop?.post?.[1]).toBeCloseTo(6 - 0.07, 6);
    const front = gridWall(() => house)({ x: 0, z: 0, heading: 0 }, { x: 0, z: 12, heading: 0 });
    expect(front).not.toHaveProperty("post");
    expect(
      gridWall(() => withoutPost(grid, 0, 6))(
        { x: 0, z: 0, heading: 0 },
        { x: 0, z: 5, heading: 0 },
      ),
    ).toBeUndefined();
  });
  it("reads the current grid each time (posts that break leave it)", () => {
    let grid = house;
    const wall = gridWall(() => grid);
    grid = createCarCollisionGrid([]);
    expect(wall({ x: 0, z: 0, heading: 0 }, { x: 0, z: 12, heading: 0 })).toBeUndefined();
  });
});
