// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createRandom, fraction } from "../../../src/trees/random";
import { pickVariant, treeClass, treeVariants } from "../../../src/trees/variants";

describe("tree variants", () => {
  it("lists 13 trees and a bush with their leaf atlases", () => {
    expect(treeVariants.map(({ name, foliage }) => `${name}:${foliage}`)).toEqual([
      "beech:broadleaf",
      "oak:broadleaf",
      "lime:broadleaf",
      "birch:broadleaf",
      "spruce:conifer",
      "fir:conifer",
      "pine:conifer",
      "bush:broadleaf",
      "maple:broadleaf",
      "chestnut:broadleaf",
      "fruit:broadleaf",
      "blue spruce:conifer",
      "larch:conifer",
      "thuja:conifer",
    ]);
  });

  it("reads class bytes: 0 and 1 give the leaf type, from 2 on they name the species", () => {
    expect([0, 1, 2, 6, 8, 10, 15].map(treeClass)).toEqual([
      { kind: 0 },
      { kind: 1 },
      { kind: 1, variant: 0 },
      { kind: 0, variant: 4 },
      { kind: 0, variant: 6 },
      { kind: 1, variant: 8 },
      { kind: 0, variant: 13 },
    ]);
    expect(() => treeClass(9)).toThrow("Unknown tree kind 9.");
    expect(() => treeClass(16)).toThrow("Unknown tree kind 16.");
  });

  it.each([
    [0, 25.01, 0, 6],
    [0, 25, 0.59, 4],
    [0, 25, 0.6, 5],
    [1, 8.99, 0.49, 3],
    [1, 8.99, 0.5, 2],
    [1, 18.01, 0.54, 0],
    [1, 18.01, 0.55, 1],
    [1, 9, 0.34, 0],
    [1, 18, 0.35, 1],
    [1, 12, 0.59, 1],
    [1, 12, 0.6, 2],
    [1, 12, 0.84, 2],
    [1, 12, 0.85, 3],
  ] as const)("kind %i, %f m, chance %f picks variant %i", (kind, height, chance, variant) => {
    expect(pickVariant(kind, height, chance)).toBe(variant);
  });
});

describe("seeded random values", () => {
  it("repeats a sequence for the same seed and stays in [0, 1)", () => {
    const first = createRandom(5);
    const values = Array.from({ length: 200 }, () => first());
    const second = createRandom(5);
    expect(Array.from({ length: 200 }, () => second())).toEqual(values);
    expect(values[0]).toBe(fraction(5, 0));
    expect(values[1]).toBe(fraction(5, 1));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    expect(new Set(values).size).toBe(200);
    const other = createRandom(6);
    expect(other()).not.toBe(values[0]);
  });
});
