// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { Scene } from "three";
import { expect, it } from "vitest";
import { createCats } from "../../../src/cats";
import { CAT_STEP } from "../../../src/cats/steering";
import { createCollider } from "../../../src/game/collision";
import { RUN_SPEED } from "../../../src/game/walker";

const open = createCollider([], []);
const player = { x: 0, y: 1, z: 0, heading: 0 };

it("adds a group, hides both cats in car and fly modes, and respawns behind the walker", () => {
  const scene = new Scene();
  const cats = createCats(scene, open, (x, z) => x + z);
  expect(scene.children).toEqual([cats.group]);
  expect(cats.group.visible).toBe(false);
  expect(cats.state()).toEqual([undefined, undefined]);

  cats.update(CAT_STEP, player, "walk");
  expect(cats.group.visible).toBe(true);
  expect(cats.state()).toEqual([
    { x: -0.9, z: -1.7 },
    { x: 0.9, z: -1.7 },
  ]);
  expect(cats.group.children[0]?.position.y).toBe(-2.6);
  const moved = { ...player, x: 20, z: 25, heading: Math.PI / 2 };
  for (const mode of ["car", "fly"] as const) {
    cats.update(CAT_STEP, moved, mode);
    expect(cats.group.visible).toBe(false);
    expect(cats.state()).toEqual([undefined, undefined]);
    cats.update(0, moved, "walk");
    expect(cats.group.visible).toBe(true);
    expect(cats.state()).toEqual([
      { x: 18.3, z: 25.9 },
      { x: 18.3, z: 24.1 },
    ]);
  }
});

it("holds partial ticks, simulates whole ticks, and returns independent position snapshots", () => {
  const split = createCats(new Scene(), open);
  const whole = createCats(new Scene(), open);
  split.update(0, player, "walk");
  whole.update(0, player, "walk");
  expect(split.group.children[0]?.position.y).toBe(1);

  const next = { ...player, z: 1 };
  const initial = split.state();
  split.update(CAT_STEP / 2, next, "walk");
  expect(split.state()).toEqual(initial);
  split.update(CAT_STEP / 2, next, "walk");
  whole.update(CAT_STEP, next, "walk");
  expect(split.state()).toEqual(whole.state());
  expect(split.state()[0]?.z).toBeCloseTo(-1.65, 12);
  assert(initial[0]);
  initial[0].z = 200;
  expect(split.state()[0]?.z).toBeCloseTo(-1.65, 12);
});

it("keeps cats with no safe slot hidden until one is available", () => {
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
  const cats = createCats(new Scene(), blocked);
  cats.update(CAT_STEP, player, "walk");
  expect(cats.group.children.map((mesh) => mesh.visible)).toEqual([false, false]);
  cats.update(CAT_STEP, { ...player, z: 10 }, "walk");
  expect(cats.group.children.map((mesh) => mesh.visible)).toEqual([true, true]);
});

it("advances 30 complete ticks after a frame stall", () => {
  const stalled = createCats(new Scene(), open);
  const fixed = createCats(new Scene(), open);
  stalled.update(0, player, "walk");
  fixed.update(0, player, "walk");
  const next = { ...player, z: 2 };
  stalled.update(2, next, "walk");
  for (let i = 0; i < 30; i++) fixed.update(CAT_STEP, next, "walk");
  expect(stalled.state()).toEqual(fixed.state());
});

it("advances the same ticks over one second at 144 Hz and 60 Hz", () => {
  const highRate = createCats(new Scene(), open);
  const fixed = createCats(new Scene(), open);
  highRate.update(0, player, "walk");
  fixed.update(0, player, "walk");
  const next = { ...player, z: 8 };
  for (let i = 0; i < 144; i++) highRate.update(1 / 144, next, "walk");
  for (let i = 0; i < 60; i++) fixed.update(CAT_STEP, next, "walk");
  expect(highRate.state()).toEqual(fixed.state());
});

it("keeps up with a moving sprint target across 250 ms frames", () => {
  const cats = createCats(new Scene(), open);
  cats.update(0, player, "walk");

  for (let frame = 1; frame <= 18; frame++) {
    const z = player.z + frame * RUN_SPEED * 0.25;
    cats.update(0.25, { ...player, z }, "walk");
    for (const cat of cats.state()) {
      assert(cat);
      expect(Math.hypot(cat.x - player.x, cat.z - z)).toBeLessThanOrEqual(6);
    }
  }

  for (const cat of cats.state()) {
    assert(cat);
    expect(cat.z).toBeCloseTo(15.437, 3);
  }
});

it("walks to both picnic seats, faces the cup when seated and goes back to following", () => {
  const cats = createCats(new Scene(), open, (x, z) => x + z);
  const seats = [
    { x: -0.57, z: 0.94, heading: 2 },
    { x: 0.57, z: 0.94, heading: -2 },
  ] as const;
  expect(cats.picnicState()).toEqual([undefined, undefined]);
  cats.update(CAT_STEP, player, "walk", seats);
  const approaching = cats.picnicState();
  expect(approaching[0]).toMatchObject({ sitting: false, z: expect.closeTo(-1.65, 1) as number });
  expect(approaching[1]).toMatchObject({ sitting: false, z: expect.closeTo(-1.65, 1) as number });

  for (let tick = 0; tick < 180; tick++) cats.update(CAT_STEP, player, "walk", seats);
  expect(cats.picnicState()).toEqual([
    { x: -0.57, y: 0.94 - 0.57, z: 0.94, sitting: true },
    { x: 0.57, y: 0.94 + 0.57, z: 0.94, sitting: true },
  ]);
  expect(cats.group.children[0]?.rotation.y).toBe(2);
  expect(cats.group.children[1]?.rotation.y).toBe(-2);
  cats.update(CAT_STEP, player, "walk");
  expect(cats.picnicState()[0]?.sitting).toBe(false);
  expect(cats.state()[0]?.z).toBeLessThan(0.94);
});

it("bounds after a player on the pogo stick: the cats rise in leaps while they move (REQ-047)", () => {
  const cats = createCats(new Scene(), open, () => 1);
  const pogo = { ...player, bounding: true };
  cats.update(CAT_STEP, pogo, "walk");
  const [red, white] = cats.group.children;
  // Sitting in their slots: on the ground.
  expect(red?.position.y).toBe(1);
  const heights: number[] = [];
  for (let tick = 1; tick <= 120; tick++) {
    cats.update(CAT_STEP, { ...pogo, z: tick * 0.08 }, "walk");
    heights.push(red?.position.y ?? NaN, white?.position.y ?? NaN);
  }
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(1);
  expect(Math.max(...heights)).toBeGreaterThan(1.2);
  expect(Math.max(...heights)).toBeLessThanOrEqual(1.25);
  // When the stick stops, the cats slow down into their slots and their leaps flatten out.
  const creep: number[] = [];
  for (let tick = 0; tick < 150; tick++) {
    cats.update(CAT_STEP, { ...pogo, z: 9.6 }, "walk");
    if (tick >= 60) creep.push(red?.position.y ?? NaN, white?.position.y ?? NaN);
  }
  expect(Math.max(...creep)).toBeLessThan(1.03);
  // Walking again, the cats keep to the ground.
  for (let tick = 0; tick < 30; tick++)
    cats.update(CAT_STEP, { ...player, z: 12 + tick * 0.02 }, "walk");
  expect(red?.position.y).toBe(1);
  expect(white?.position.y).toBe(1);
});
