// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: the look of the wooden ramps: planks, sides, posts and a red and white edge,
// and the earth over a hole before one.
import { Vector3 } from "three";
import { expect, test } from "vitest";
import { rampGeometry } from "../../../src/street/rampMesh";
import { APRON, RAMP_WIDTH, withRamps, type Ramp } from "../../../src/street/ramps";

const ramp: Ramp = { x: 10, z: 20, heading: Math.PI / 2, length: 7, height: 1.55 };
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
  expect(max.x).toBeCloseTo(17, 1);
  expect(max.z - min.z).toBeCloseTo(RAMP_WIDTH, 1);
  expect(min.y).toBeLessThan(ground(10));
  expect(max.y).toBeLessThan(ground(17) + 1.55 + 0.12);
});

test("the planks lie just above the height that carries the wheels", () => {
  const height = withRamps(ground, [ramp]);
  const deck = vertices.filter(({ up, tone }) => up > 0.85 && tone[0] < 0.8 && tone[2] < 0.3);
  expect(deck.length).toBeGreaterThan(40);
  for (const { at } of deck) {
    const lift = at.y - height(Math.min(16.999, Math.max(10, at.x)), 20);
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
  for (const { at } of [...red, ...white]) expect(at.x).toBeGreaterThan(16.5);
  const two = rampGeometry([ramp, { ...ramp, x: 100 }], ground);
  expect(two.getAttribute("position").count).toBe(2 * position.count);
});

test("the earth over a hole lies just above the ground that carries the wheels, and ends in it", () => {
  // It falls 2 cm per metre beside the way too, so the sides are filled as well.
  const hole = (x: number, z: number) => 2 - 0.5 * Math.max(0, 1 - Math.hypot(x - 5, z - 20) / 9);
  const filled: Ramp = { ...ramp, apron: [2, 2] };
  const height = withRamps(hole, [filled]);
  const points = rampGeometry([filled], hole).getAttribute("position");
  const tones = rampGeometry([filled], hole).getAttribute("color");
  const earth = Array.from({ length: points.count }, (_, i) => i)
    .filter((i) => Math.abs(tones.getX(i) - 0.16) < 1e-3)
    .map((i) => new Vector3().fromBufferAttribute(points, i));
  // 12 rows of 8 parts before the ramp, and one part on each side along its 7 m; two triangles each.
  expect(earth).toHaveLength((12 * 8 + 7 * 2) * 6);
  let inner = 0;
  for (const { x, y, z } of earth) {
    const across = Math.abs(z - 20);
    const edge = across > RAMP_WIDTH / 2 + APRON.fade - 0.01 || x < 10 - APRON.length + 0.01;
    if (edge) expect(y).toBeCloseTo(hole(x, z) - 0.03, 4);
    else if (x < 9.99) {
      expect(y).toBeCloseTo(height(x, z) + 0.03, 4);
      inner += 1;
    }
  }
  expect(inner).toBeGreaterThan(300);
  // Without a hole there is none.
  expect(rampGeometry([ramp], hole).getAttribute("position").count).toBe(
    points.count - earth.length,
  );
});
