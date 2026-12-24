// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: the look of the wooden ramps: planks, sides, posts and a red and white edge.
import { Vector3 } from "three";
import { expect, test } from "vitest";
import { rampGeometry } from "../../../src/street/rampMesh";
import { RAMP_WIDTH, withRamps, type Ramp } from "../../../src/street/ramps";

const ramp: Ramp = { x: 10, z: 20, heading: Math.PI / 2, length: 6, height: 0.9 };
const ground = (x: number) => 2 + x / 100;
const geometry = rampGeometry([ramp], ground);
const position = geometry.getAttribute("position");
const normal = geometry.getAttribute("normal");
const color = geometry.getAttribute("color");
const vertices = Array.from({ length: position.count }, (_, i) => ({
  at: new Vector3().fromBufferAttribute(position, i),
  up: normal.getY(i),
  tone: [color.getX(i), color.getY(i), color.getZ(i)] as const,
}));

test("it fills the footprint that the cars feel, and stands on the ground", () => {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox as { min: Vector3; max: Vector3 };
  expect(min.x).toBeCloseTo(10, 1);
  expect(max.x).toBeCloseTo(16, 1);
  expect(max.z - min.z).toBeCloseTo(RAMP_WIDTH, 1);
  expect(min.y).toBeLessThan(ground(10));
  expect(max.y).toBeLessThan(ground(16) + 0.9 + 0.12);
});

test("the planks lie just above the height that carries the wheels", () => {
  const height = withRamps(ground, [ramp]);
  const deck = vertices.filter(({ up, tone }) => up > 0.9 && tone[0] < 0.8 && tone[2] < 0.3);
  expect(deck.length).toBeGreaterThan(40);
  for (const { at } of deck) {
    const lift = at.y - height(Math.min(15.999, Math.max(10, at.x)), 20);
    expect(lift).toBeGreaterThan(0);
    expect(lift).toBeLessThan(0.05);
  }
  expect(new Set(deck.map(({ tone }) => tone.join())).size).toBeGreaterThan(2);
});

test("red and white boards mark the edge, and more ramps make one longer geometry", () => {
  const red = vertices.filter(({ tone }) => tone[0] > 0.5 && tone[1] < 0.1);
  const white = vertices.filter(({ tone }) => Math.min(...tone) > 0.7);
  expect(red.length).toBeGreaterThan(0);
  expect(white.length).toBeGreaterThan(0);
  for (const { at } of [...red, ...white]) expect(at.x).toBeGreaterThan(15.5);
  const two = rampGeometry([ramp, { ...ramp, x: 100 }], ground);
  expect(two.getAttribute("position").count).toBe(2 * position.count);
});
