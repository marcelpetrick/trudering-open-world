// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { RED, WHITE, createCatModel } from "../../../src/cats/model";
import { CAT_STEP, spawnCat, stepCat, type CatState } from "../../../src/cats/steering";
import { createCollider, type Point } from "../../../src/game/collision";
import { RUN_SPEED, WALK_SPEED } from "../../../src/game/walker";

const open = createCollider([], []);
const origin = { x: 0, z: 0, heading: 0 };
const offset = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const wall = createCollider(
  [
    [
      { x: 0, z: -6 },
      { x: 1, z: -6 },
      { x: 1, z: 6 },
      { x: 0, z: 6 },
    ],
  ],
  [],
);

function onLeft(x: number, z: number): CatState {
  return { x, z, heading: 0, phase: 0, sitting: false, blockedSteps: 0 };
}

describe("cat steering", () => {
  it.each([WALK_SPEED, RUN_SPEED])("keeps both cats within 6 m at %s m/s", (speed) => {
    const player = { ...origin };
    let red = spawnCat(player, -1, open);
    assert(red);
    let white = spawnCat(player, 1, open, red);
    assert(white);
    expect(red).toMatchObject({ x: -0.9, z: -1.7 });
    expect(white).toMatchObject({ x: 0.9, z: -1.7 });

    for (let i = 0; i < 1800; i++) {
      player.heading = i * 0.004;
      player.x += Math.sin(player.heading) * speed * CAT_STEP;
      player.z += Math.cos(player.heading) * speed * CAT_STEP;
      red = stepCat(red, player, -1, open, white);
      white = stepCat(white, player, 1, open, red);
      expect(Math.max(offset(red, player), offset(white, player))).toBeLessThan(6);
      expect(offset(red, white)).toBeGreaterThanOrEqual(0.65);
    }
    expect(red.sitting).toBe(false);
    expect(white.sitting).toBe(false);
  });

  it("slows near the slot, then sits still", () => {
    const start = onLeft(-0.9, -4);
    const far = stepCat(start, origin, -1, open);
    const nearStart = { ...start, z: -1.9 };
    const near = stepCat(nearStart, origin, -1, open);
    expect(far.z - start.z).toBeCloseTo(6 * CAT_STEP, 12);
    expect(near.z - nearStart.z).toBeCloseTo(0.6 * CAT_STEP, 12);

    let cat = near;
    for (let i = 0; i < 180; i++) cat = stepCat(cat, origin, -1, open);
    expect(cat).toMatchObject({ x: -0.9, sitting: true, blockedSteps: 0 });
    expect(cat.z).toBeCloseTo(-1.7, 1);
    expect(stepCat(cat, origin, -1, open)).toEqual(cat);
  });

  it("slides along a wall while approaching a slot on the other side", () => {
    const player = { x: 2, z: 6.5, heading: 0 };
    let cat = onLeft(-0.68, 0);
    for (let i = 0; i < 50; i++) {
      cat = stepCat(cat, player, 1, wall);
      expect(cat.x).toBeCloseTo(-0.68, 12);
      expect(wall.insideFootprint(cat.x, cat.z)).toBe(false);
    }
    expect(cat.z).toBeGreaterThan(3);
  });

  it("recovers after two seconds blocked and uses a clear slot when the usual slot is inside", () => {
    const player = { x: 1.4, z: 1.7, heading: 0 };
    let cat = onLeft(-0.68, 0);
    for (let i = 0; i < 119; i++) {
      cat = stepCat(cat, player, 1, wall);
      expect(cat.x).toBeCloseTo(-0.68, 12);
      expect(cat.blockedSteps).toBe(i + 1);
    }
    expect(stepCat(cat, player, 1, wall)).toEqual(spawnCat(player, 1, wall));

    const blockedSlot = spawnCat(player, -1, wall);
    assert(blockedSlot);
    expect(blockedSlot).toMatchObject({ x: 2.05, z: 0.7, sitting: true });
    expect(wall.insideFootprint(blockedSlot.x, blockedSlot.z)).toBe(false);
  });

  it("spawns on the player's side of a thin wall and follows a sprint away from it", () => {
    const fence = createCollider(
      [
        [
          { x: 0, z: -20 },
          { x: 0.2, z: -20 },
          { x: 0.2, z: 20 },
          { x: 0, z: 20 },
        ],
      ],
      [],
    );
    const player = { ...origin, x: -0.31 };
    let red = spawnCat(player, -1, fence);
    assert(red);
    let white = spawnCat(player, 1, fence, red);
    assert(white);
    expect(white).toMatchObject({ x: -0.96, z: -1 });
    player.heading = -Math.PI / 2;
    for (let i = 0; i < 180; i++) {
      player.x -= RUN_SPEED * CAT_STEP;
      red = stepCat(red, player, -1, fence, white);
      white = stepCat(white, player, 1, fence, red);
      expect(Math.max(offset(red, player), offset(white, player))).toBeLessThan(6);
      expect(Math.max(red.x, white.x)).toBeLessThan(0);
    }
  });

  it.each([
    { x: -0.7, heading: -Math.PI / 2, forward: 0 },
    { x: -0.31, heading: -Math.PI / 2, forward: 1.2 },
  ])(
    "spawns and recovers when the wall blocks the rear slots at x=$x",
    ({ x, heading, forward }) => {
      const thickWall = createCollider(
        [
          [
            { x: 0, z: -6 },
            { x: 6, z: -6 },
            { x: 6, z: 6 },
            { x: 0, z: 6 },
          ],
        ],
        [],
      );
      const player = { x, z: 0, heading };
      const red = spawnCat(player, -1, thickWall);
      assert(red?.sitting);
      expect(red.x).toBeCloseTo(x - forward, 12);
      expect(red.z).toBeCloseTo(-0.9, 12);
      const white = spawnCat(player, 1, thickWall, red);
      assert(white?.sitting);
      expect(white.x).toBeCloseTo(x - forward, 12);
      expect(white.z).toBeCloseTo(0.9, 12);
      expect(stepCat(onLeft(-20, 0), player, -1, thickWall, white)).toEqual(red);
      expect(stepCat(onLeft(-20, 0), player, 1, thickWall, red)).toEqual(white);
      const stuck = { ...onLeft(6.68, red.z), blockedSteps: 119 };
      expect(stepCat(stuck, player, -1, thickWall, white)).toEqual(red);
    },
  );

  it.each([
    ["red", RED, -1, -Math.PI / 2],
    ["white", WHITE, 1, -Math.PI / 2],
  ] as const)("keeps the posed %s cat outside a footprint", (_, coat, side, heading) => {
    // At this heading the primary slot is 0.20 m from the wall, with the tail facing it.
    const player = { x: -1.9, z: 0, heading };
    const cat = spawnCat(player, side, wall);
    assert(cat?.sitting);
    const { mesh, pose } = createCatModel(coat);
    mesh.position.set(cat.x, 0, cat.z);
    mesh.rotation.y = cat.heading;
    pose(cat.phase, cat.sitting);
    mesh.updateMatrixWorld(true);
    const vertex = new Vector3();
    let maxX = -Infinity;
    for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) {
      mesh.localToWorld(mesh.getVertexPosition(i, vertex));
      maxX = Math.max(maxX, vertex.x);
    }
    expect(maxX).toBeLessThanOrEqual(0);
    expect(cat.x).toBeCloseTo(-0.9, 12);
  });

  it("rejects a clear slot when the route from the player crosses a footprint", () => {
    const obstacle = createCollider(
      [
        [
          { x: -0.49, z: -0.89 },
          { x: -0.41, z: -0.89 },
          { x: -0.41, z: -0.81 },
          { x: -0.49, z: -0.81 },
        ],
      ],
      [],
    );
    expect(obstacle.clearance(-0.9, -1.7, 1)).toBeGreaterThan(0.68);
    expect(spawnCat(origin, -1, obstacle)).toMatchObject({ x: 0.65, z: -1 });
  });

  it("pursues from exactly 15 m and resets to a rear slot beyond 15 m", () => {
    const atLimit = onLeft(0, -15);
    const far = onLeft(0, -15.01);
    expect(offset(stepCat(atLimit, origin, -1, open), origin)).toBeGreaterThan(14);
    expect(stepCat(far, origin, -1, open)).toEqual(spawnCat(origin, -1, open));
  });

  it("leaves an occupied slot clear and rejects all blocked spawn spots", () => {
    const occupied = spawnCat(origin, -1, open);
    assert(occupied);
    const fallback = spawnCat(origin, -1, open, occupied);
    assert(fallback);
    expect(fallback).toMatchObject({ x: -0.65, z: -1 });
    expect(stepCat(fallback, origin, -1, open, occupied)).toEqual(fallback);
    const blocked = createCollider(
      [
        [
          { x: -5, z: -5 },
          { x: 5, z: -5 },
          { x: 5, z: 5 },
          { x: -5, z: 5 },
        ],
      ],
      [],
    );
    expect(spawnCat(origin, -1, blocked)).toBeUndefined();
    const far = onLeft(0, -16);
    expect(stepCat(far, origin, -1, blocked)).toEqual(far);
    const trapped = { ...onLeft(-0.9, -5.68), blockedSteps: 119 };
    expect(stepCat(trapped, origin, -1, blocked)).toEqual({ ...trapped, blockedSteps: 120 });
    const inTheWay = onLeft(-0.9, -2.35);
    const aboutToCollide = onLeft(-0.9, -3);
    const stopped = stepCat(aboutToCollide, origin, -1, open, inTheWay);
    expect(stopped).toEqual({ ...aboutToCollide, blockedSteps: 1 });
  });
});
