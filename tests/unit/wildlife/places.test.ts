// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: the forest grid as the game reads it.
import { describe, expect, it } from "vitest";
import { parsePlaces, woodBetween } from "../../../src/wildlife/places";
import { gridFile, woodOf } from "./woods";

describe("REQ-092 the places of the wild animals", () => {
  it("reads the bits from the north-west corner on, row by row", () => {
    // 10 columns and 3 rows from (140, 100) on, as in tests/pipeline/test_wildlife.py.
    const places = parsePlaces(gridFile([10, 3, 140, 100, 4], [0b1, 0b10, 0b100000, 0]));
    expect(places.count).toBe(3);
    expect([0, 1, 2].map(places.at)).toEqual([
      { x: 142, z: 102 },
      { x: 178, z: 102 },
      { x: 146, z: 110 },
    ]);
  });

  it("holds a cell up to its edges, and nothing outside the grid", () => {
    const { has } = woodOf(["#.", ".#"]);
    expect([has(0, 0), has(3.99, 3.99), has(4, 4), has(7.99, 7.99)]).toEqual(Array(4).fill(true));
    expect([has(4, 3.99), has(3.99, 4)]).toEqual([false, false]);
    // Without the check of the columns, (-1, 5) would be the last cell of the first row.
    expect([has(-0.01, 1), has(1, -0.01), has(8, 7), has(7, 8)]).toEqual(Array(4).fill(false));
    expect(woodOf([".#", "##"]).has(-1, 5)).toBe(false);
    expect(woodOf(["..", "#."]).has(9, 1)).toBe(false);
  });

  it("knows whether a straight way stays in the wood", () => {
    const wood = woodOf(["###", "#.#"]);
    const at = (x: number, z: number) => ({ x, z });
    expect(woodBetween(wood, at(1, 1), at(11, 3))).toBe(true);
    expect(woodBetween(wood, at(1, 1), at(1, 1))).toBe(true);
    // Both ends are in the wood, and the clearing is between them.
    expect(woodBetween(wood, at(2, 6), at(10, 6))).toBe(false);
    // It cuts the corner of the clearing: 0.3 m of it are no wood.
    expect(woodBetween(wood, at(3.5, 4.4), at(4.7, 3.8))).toBe(false);
    expect(woodBetween(wood, at(1, 1), at(1, -1))).toBe(false);
  });

  it.each([
    ["header", new ArrayBuffer(13)],
    ["header", gridFile([8, 1, 0, 0, 4], [1], "WLD2")],
    ["size", gridFile([9, 1, 0, 0, 4], [1])],
    ["size", gridFile([8, 1, 0, 0, 4], [1, 0])],
    ["size", gridFile([8, 1, 0, 0, 0], [1])],
    ["wood", gridFile([8, 1, 0, 0, 4], [0])],
  ])("refuses a file with a bad %s", (part, bytes) => {
    expect(() => parsePlaces(bytes)).toThrow(`Wildlife: bad ${part}`);
  });
});
