// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: whole things by square of the map.
import { Box3, Vector3 } from "three";
import { expect, it } from "vitest";
import { bySquare, cellBox } from "../../src/cullSquares";

it("puts things into the squares of their places, in the order in which they come", () => {
  const places: Record<string, [number, number]> = {
    a: [0, 0],
    b: [191.9, 191.9],
    c: [192, 0],
    d: [-0.1, 0],
    e: [10, -192],
    f: [383, 1],
  };
  const squares = bySquare(Object.keys(places), (name) => places[name] ?? []);
  expect(squares).toEqual([["a", "b"], ["c", "f"], ["d"], ["e"]]);
  expect(bySquare([], () => [0, 0])).toEqual([]);
});

it("writes a box of three.js as six numbers", () => {
  expect(cellBox(new Box3(new Vector3(1, 2, 3), new Vector3(4, 5, 6)))).toEqual([1, 2, 3, 4, 5, 6]);
});
