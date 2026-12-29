// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-102: the figure in the air flaps its arms, and kicks when it is not on the pogo stick.
import { expect, it } from "vitest";
import { flapPose } from "../../../src/border/flap";
import { blast } from "../../../src/border/blast";
import { createFigurePose } from "../../../src/character/pose";
import { createRandom } from "../../../src/fx/random";

const base = createFigurePose();

it("begins and ends as the figure stood, and leaves that pose alone", () => {
  const before = structuredClone(base);
  for (const share of [0, 1]) expect(flapPose(base, 4.2 * share, share, false)).toEqual(before);
  flapPose(base, 1, 0.3, false);
  expect(base).toEqual(before);
});

it("beats both arms up and down several times a second", () => {
  const rolls = Array.from({ length: 60 }, (_, i) => {
    const [left, right] = flapPose(base, 1 + i / 60, 0.4, true).arms;
    expect(left.roll).toBe(right.roll);
    return left.roll;
  });
  expect(Math.max(...rolls)).toBeCloseTo(2.2, 1);
  expect(Math.min(...rolls)).toBeCloseTo(0.7, 1);
  const turns = rolls.filter((roll, i) => (roll - 1.45) * ((rolls[i - 1] ?? roll) - 1.45) < 0);
  expect(turns.length).toBeGreaterThanOrEqual(6);
});

it("kicks on foot, and keeps the feet on the pogo stick", () => {
  const stands = structuredClone(flapPose(base, 1.1, 0.4, true).feet);
  expect(stands).toEqual(base.feet);
  const [left, right] = flapPose(base, 1.1, 0.4, false).feet;
  expect(left.y).toBeCloseTo(base.feet[0].y + 0.12, 9);
  expect(left.z - base.feet[0].z).toBeCloseTo(base.feet[1].z - right.z, 9);
  expect(Math.abs(left.z - base.feet[0].z)).toBeGreaterThan(0.1);
});

it("bangs with a flash, sparks and a ring of dust that a longer vehicle makes larger", () => {
  const at = { x: 1, y: 500, z: 2, heading: 0 };
  const small = blast(at, 0.3, createRandom(1));
  const large = blast(at, 6, createRandom(1));
  expect(small).toHaveLength(43);
  expect(small.filter(({ glow }) => glow)).toHaveLength(15);
  expect(small[0]).toMatchObject({ x: 1, z: 2, life: 0.3, glow: true });
  const dust = (all: typeof small) => all.filter(({ glow }) => !glow);
  for (const one of dust(small)) expect(Math.hypot(one.vx, one.vz)).toBeGreaterThanOrEqual(4);
  // It goes to all sides.
  expect(new Set(dust(small).map(({ vx, vz }) => `${vx > 0} ${vz > 0}`)).size).toBe(4);
  expect(large[0]?.size0).toBeCloseTo(12, 6);
  expect(small[0]?.size0).toBeCloseTo(4.65, 6);
});
