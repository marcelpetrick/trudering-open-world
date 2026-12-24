// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  heightAt,
  parseTerrain,
  vertexHeight,
  type TerrainGrid,
} from "../../src/game/terrainHeight";

// 3 × 2 vertices, 2 m apart; heights in centimetres, row by row (north row first).
const grid: TerrainGrid = { width: 3, height: 2, step: 2, xMin: -2, zMin: 10, heightUnit: 0.01 };
function bytes(values: number[]) {
  const data = new DataView(new ArrayBuffer(values.length * 2));
  values.forEach((value, index) => data.setUint16(index * 2, value, true));
  return data.buffer;
}
const field = parseTerrain(grid, bytes([100, 200, 300, 500, 900, 700]));

describe("parseTerrain", () => {
  it("reads little-endian heights in the manifest unit", () => {
    expect(vertexHeight(field, 0, 0)).toBe(1);
    expect(vertexHeight(field, 2, 0)).toBe(3);
    expect(vertexHeight(field, 1, 1)).toBe(9);
  });
  it("reads ground below the zero height (REQ-069)", () => {
    const data = new DataView(bytes([0, 0, 0, 0, 0, 0]));
    data.setInt16(2, -150, true);
    expect(vertexHeight(parseTerrain(grid, data.buffer), 1, 0)).toBeCloseTo(-1.5, 9);
  });
  it("rejects data that does not match the grid", () => {
    expect(() => parseTerrain(grid, bytes([1, 2, 3]))).toThrow(
      "Terrain data does not match the manifest grid.",
    );
  });
  it("rejects a grid with fewer than 2 × 2 vertices", () => {
    expect(() => parseTerrain({ ...grid, height: 1 }, bytes([1, 2, 3]))).toThrow(
      "Terrain grid needs at least 2 × 2 vertices.",
    );
  });
});

describe("heightAt", () => {
  it("returns the vertex height on a vertex", () => {
    expect(heightAt(field, -2, 10)).toBe(1);
    expect(heightAt(field, 0, 10)).toBe(2);
    expect(heightAt(field, 2, 12)).toBe(7);
  });
  it("interpolates bilinearly inside a cell", () => {
    // Bilinear: (1.5 + 7) / 2. A triangle split would give 3.5 here.
    expect(heightAt(field, -1, 11)).toBeCloseTo(4.25, 10);
    expect(heightAt(field, 1, 10.5)).toBeCloseTo(0.75 * 2.5 + 0.25 * 8, 10);
  });
  it("clamps positions outside the grid to the nearest edge", () => {
    expect(heightAt(field, -100, 0)).toBe(1);
    expect(heightAt(field, 100, 100)).toBe(7);
    expect(heightAt(field, 3, 11)).toBeCloseTo(5, 10);
  });
});
