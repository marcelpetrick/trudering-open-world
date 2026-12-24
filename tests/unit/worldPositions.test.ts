// SPDX-License-Identifier: GPL-3.0-or-later
import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, Mesh } from "three";
import { expect, it } from "vitest";
import { worldPositions } from "../../src/worldPositions";

const corners = [0, 1, 2, 3, 4, 5, 6, 7, 8];

it("hands out the numbers of a mesh that stands at the origin without a copy", () => {
  const position = new Float32BufferAttribute(corners, 3);
  const mesh = new Mesh(new BufferGeometry().setAttribute("position", position));
  expect(worldPositions(mesh)).toBe(position.array);
});

it("moves the places of a mesh in a moved group into the world", () => {
  const position = new Float32BufferAttribute(corners, 3);
  const mesh = new Mesh(new BufferGeometry().setAttribute("position", position));
  const group = new Group();
  group.position.set(10, 20, 30);
  group.add(mesh);
  expect([...worldPositions(mesh)]).toEqual([10, 21, 32, 13, 24, 35, 16, 27, 38]);
  expect([...position.array]).toEqual(corners);
});

it("reads packed whole numbers as the shader does", () => {
  const position = new BufferAttribute(new Int16Array([32767, 0, -32767]), 3, true);
  const mesh = new Mesh(new BufferGeometry().setAttribute("position", position));
  expect([...worldPositions(mesh)]).toEqual([1, 0, -1]);
});
