// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the points of a menu vehicle in the traffic bring what the shader needs.
import { expect, it } from "vitest";
import { KIND, menuGeometry, type Look } from "../../../src/cars/menuForm";

it("each point has its place, normal, colour, kind, piece and shine", () => {
  const table: Look[] = [
    { kind: KIND.paint, piece: 0, colour: [1, 0.5, 0.25], roughness: 0.4, metalness: 0 },
    { kind: KIND.plain, piece: 3, colour: [0, 0, 0.125], roughness: 1, metalness: 1 },
  ];
  const positions = [0, 0, 0, 1, 0, 0, 0, 2, 0];
  const normals = [0, 0, 1, 0, 0, 1, 0, 1, 0];
  const made = menuGeometry(
    { positions, normals, looks: [0, 1, 1], index: [0, 1, 2, 2, 1, 0] },
    table,
  );
  const values = (name: string) => Array.from(made.getAttribute(name).array);
  expect(values("position")).toEqual(positions);
  expect(values("normal")).toEqual(normals);
  expect(values("tint")).toEqual([1, 0.5, 0.25, 0, 0, 0.125, 0, 0, 0.125]);
  expect(values("look")).toEqual([1, 0, 102, 0, 0, 3, 255, 255, 0, 3, 255, 255]);
  expect(Array.from(made.index?.array ?? [])).toEqual([0, 1, 2, 2, 1, 0]);
});
