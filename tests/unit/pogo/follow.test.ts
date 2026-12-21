// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { Scene } from "three";
import { expect, it } from "vitest";
import { createCats } from "../../../src/cats";
import { CAT_STEP } from "../../../src/cats/steering";
import { createCollider } from "../../../src/game/collision";
import { STEP, type WalkerWorld } from "../../../src/game/walker";
import { mountPogo, stepPogo, type PogoInput } from "../../../src/pogo/physics";

const open = createCollider([], []);
const world: WalkerWorld = { resolve: (_px, _pz, x, z) => ({ x, z }), heightAt: () => 0 };

it("keeps both cats within 6 m after ten big jumps at full speed in a curve (REQ-047, REQ-008)", () => {
  expect(CAT_STEP).toBe(STEP);
  const cats = createCats(new Scene(), open, () => 0);
  let pogo = mountPogo({ x: 0, z: 0, heading: 0, vx: 0, vz: 0 }, world);
  const input: PogoInput = { forward: 1, strafe: 0, run: true, jump: true };
  let gaps: number[] = [];
  let tick = 0;
  while (pogo.bounces <= 10) {
    // A wide left curve: the camera yaw turns while the stick jumps.
    pogo = stepPogo(pogo, input, tick * 0.002, world);
    cats.update(
      STEP,
      { x: pogo.x, y: 0, z: pogo.z, heading: pogo.heading, bounding: true },
      "walk",
    );
    gaps = cats.state().map((cat) => {
      assert(cat);
      return Math.hypot(cat.x - pogo.x, cat.z - pogo.z);
    });
    expect(Math.max(...gaps)).toBeLessThanOrEqual(6);
    tick++;
  }
  // Ten jumps cover more than 60 m, and both cats are still close behind.
  expect(Math.hypot(pogo.x, pogo.z)).toBeGreaterThan(60);
  expect(Math.max(...gaps)).toBeLessThanOrEqual(6);
});
