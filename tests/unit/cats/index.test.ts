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
