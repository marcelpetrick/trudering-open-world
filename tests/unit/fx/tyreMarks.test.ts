// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-066: marks of sliding tyres: joined strips, a bounded count, and they fade.
import { Group, type Mesh } from "three";
import { expect, test } from "vitest";
import { createTyreMarks, MARK_SECONDS, MAX_TYRE_MARKS } from "../../../src/fx/tyreMarks";
import { tyreSmoke } from "../../../src/fx/tyreSmoke";
import { createRandom } from "../../../src/fx/random";

function setup() {
  const parent = new Group();
  const marks = createTyreMarks(parent, (x) => x / 100);
  const mesh = parent.children[0] as Mesh;
  const read = (name: string, vertex: number) => {
    const attribute = mesh.geometry.getAttribute(name);
    return Array.from({ length: attribute.itemSize }, (_, axis) =>
      attribute.getComponent(vertex, axis),
    );
  };
  return { marks, mesh, read };
}

test("a sliding wheel draws a strip whose pieces share their edges", () => {
  const { marks, mesh, read } = setup();
  expect(mesh.visible).toBe(false);
  marks.step(1 / 60, [{ wheel: 2, x: 0, z: 0, strength: 1, soft: false }]);
  expect(marks.count).toBe(0);
  // Shorter than one piece: nothing yet.
  marks.step(1 / 60, [{ wheel: 2, x: 0, z: 0.1, strength: 1, soft: false }]);
  expect(marks.count).toBe(0);
  marks.step(1 / 60, [{ wheel: 2, x: 0, z: 0.4, strength: 1, soft: false }]);
  marks.step(1 / 60, [{ wheel: 2, x: 0.3, z: 0.8, strength: 1, soft: false }]);
  expect(marks.count).toBe(2);
  expect(mesh.visible).toBe(true);
  expect(mesh.geometry.drawRange.count).toBe(12);
  // The end of the first piece is the start of the second one.
  expect(read("position", 4)).toEqual(read("position", 2));
  expect(read("position", 5)).toEqual(read("position", 3));
  const [x = 0, y = 0] = read("position", 7);
  expect(y).toBeCloseTo(x / 100 + 0.014, 5);
  // Rubber on the street is nearly black; soft ground shows brown earth.
  marks.step(1 / 60, [{ wheel: 0, x: 50, z: 0, strength: 0.5, soft: true }]);
  marks.step(1 / 60, [{ wheel: 0, x: 50, z: 0.5, strength: 0.5, soft: true }]);
  const [dark = 1] = read("color", 0);
  const [brown = 0, , blue = 1] = read("color", 8);
  expect(dark).toBeLessThan(0.05);
  expect(brown).toBeGreaterThan(blue);
  expect(read("color", 8)[3]).toBeCloseTo((read("color", 0)[3] ?? 0) / 2, 5);
});

test("a wheel that grips or was put elsewhere starts a new strip", () => {
  const { marks } = setup();
  const at = (z: number, strength = 1) => [{ wheel: 2, x: 0, z, strength, soft: false }];
  marks.step(1 / 60, at(0));
  marks.step(1 / 60, at(0.4));
  marks.step(1 / 60, at(0.8, 0));
  marks.step(1 / 60, at(1.2));
  expect(marks.count).toBe(1);
  marks.step(1 / 60, at(40));
  expect(marks.count).toBe(1);
  marks.step(1 / 60, []);
  marks.step(1 / 60, at(40.4));
  expect(marks.count).toBe(1);
});

test("the marks fade, go, and the oldest make room", () => {
  const { marks, mesh, read } = setup();
  const slide = (from: number, pieces: number) => {
    for (let i = 0; i <= pieces; i++)
      marks.step(0, [{ wheel: 2, x: 0, z: from + i * 0.4, strength: 1, soft: false }]);
  };
  slide(0, 1);
  const fresh = read("color", 0)[3] ?? 0;
  for (let i = 0; i < (MARK_SECONDS / 2) * 60; i++) marks.step(1 / 60, []);
  expect(read("color", 0)[3]).toBeLessThan(0.6 * fresh);
  for (let i = 0; i < (MARK_SECONDS / 2) * 60 + 60; i++) marks.step(1 / 60, []);
  expect(marks.count).toBe(0);
  expect(mesh.visible).toBe(false);
  slide(100, MAX_TYRE_MARKS + 5);
  expect(marks.count).toBe(MAX_TYRE_MARKS);
  expect(mesh.geometry.drawRange.count).toBe(6 * MAX_TYRE_MARKS);
});

test("smoke is white on the street and brown and low on soft ground", () => {
  const random = createRandom(1);
  const at = { x: 1, y: 2, z: 3 };
  const rubber = tyreSmoke(at, [4, 0], false, random);
  const earth = tyreSmoke(at, [4, 0], true, random);
  expect(rubber.r).toBeCloseTo(rubber.b, 9);
  expect(rubber.r).toBeGreaterThan(0.6);
  expect(earth.r).toBeGreaterThan(earth.b + 0.05);
  expect(earth.size1).toBeLessThan(rubber.size1);
  for (const { x, y, z, vx, alpha1, glow, life } of [rubber, earth]) {
    expect(Math.hypot(x - 1, z - 3)).toBeLessThan(0.3);
    expect(y).toBeGreaterThanOrEqual(2);
    expect(vx).toBeGreaterThan(0);
    expect(alpha1).toBe(0);
    expect(glow).toBe(false);
    expect(life).toBeLessThan(2.5);
  }
});
