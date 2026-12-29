// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: the ramps in the game: found with the world data, solid for cars, and drawn.
import { Group, type Mesh } from "three";
import { expect, test } from "vitest";
import { createCarCollisionGrid, type CollisionRing } from "../../../src/car/collision";
import type { WalkGraph } from "../../../src/npc/graph";
import { createBreakables } from "../../../src/street/breakables";
import { emptyStreetLife } from "../../../src/street/furniture";
import { installRamps, rampWorld } from "../../../src/street/installRamps";
import type { Ramp } from "../../../src/street/ramps";

const walk = { xs: Float64Array.of(), zs: Float64Array.of(), edges: [] } as unknown as WalkGraph;
const around = (x: number, z: number, half: number): CollisionRing => [
  [x - half, z - half],
  [x + half, z - half],
  [x + half, z + half],
  [x - half, z + half],
];

const flat: (x: number, z: number) => number = () => 3;

function meadow(rings: CollisionRing[] = []) {
  const ramps: Ramp[] = [];
  const roads = { groundAt: flat, surfaceAt: () => "other" as const, tileSize: 7 };
  const world = rampWorld(
    {
      group: new Group(),
      heightAt: flat,
      roads,
      area: {
        bounds: { xMin: -400, xMax: 400, zMin: -400, zMax: 400 },
        contains: (x: number, z: number) => Math.hypot(x, z) < 400,
      },
      carSpawn: [0, 3, 0, 0] as const,
    },
    ramps,
  );
  const breakables = createBreakables({
    grid: createCarCollisionGrid(rings, []),
    street: emptyStreetLife(),
    trees: [],
    groundAt: world.heightAt,
  });
  return { ramps, world, breakables };
}

test("the ground of the world has the ramps, and they are solid and drawn once", () => {
  const { ramps, world, breakables } = meadow();
  const [before] = [breakables.grid.cells.size];
  installRamps(ramps, world, breakables, walk);
  expect(ramps.length).toBeGreaterThan(1);
  expect(breakables.grid.cells.size).toBeGreaterThan(before);
  const [{ x, z, heading, length, height }] = ramps as [Ramp];
  const [ex, ez] = [
    x + (length - 0.001) * Math.sin(heading),
    z + (length - 0.001) * Math.cos(heading),
  ];
  expect(world.heightAt(ex, ez)).toBeCloseTo(3 + height, 2);
  expect(world.roads.groundAt(ex, ez)).toBeCloseTo(3 + height, 2);
  expect(world.roads.tileSize).toBe(7);
  expect(world.group.children.map(({ name }) => name)).toEqual(["ramps"]);
  expect((world.group.children[0] as Mesh).castShadow).toBe(true);
});

test("what stands on the meadow keeps the ramps away", () => {
  const { ramps, world, breakables } = meadow([around(0, 0, 395)]);
  installRamps(ramps, world, breakables, walk);
  expect(ramps).toEqual([]);
  expect(world.group.children).toEqual([]);
});

test("a world without roads or without paths has no ramps", () => {
  const { ramps, world, breakables } = meadow();
  installRamps(ramps, world, breakables, undefined);
  const plain = rampWorld({ ...world, roads: undefined }, ramps);
  installRamps(ramps, plain, breakables, walk);
  expect(ramps).toEqual([]);
  expect(plain.roads).toBeUndefined();
});
