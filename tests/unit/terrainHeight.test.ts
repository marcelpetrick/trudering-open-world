// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  heightAt,
  parseTerrain,
  unpackTerrain,
  vertexHeight,
  type TerrainGrid,
} from "../../src/game/terrainHeight";
import { packDeltas } from "./packDeltas";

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

describe("unpackTerrain (REQ-073)", () => {
  // Each height less the one to the north, row by row; the first row stays as it is.
  const rows = [100, -200, 300, 400, 1100, 400];
  const file = (name: string, steps = rows) =>
    Uint8Array.of(...new TextEncoder().encode(name), ...packDeltas(steps)).buffer;

  it("adds up the steps to the east and to the south", () => {
    const heights = unpackTerrain(grid, file("TER2"));
    expect([...new Int16Array(heights)]).toEqual([100, -200, 300, 500, 900, 700]);
    expect(vertexHeight(parseTerrain(grid, heights), 1, 0)).toBe(-2);
  });
  it("says so when the file has the older format", () => {
    const old = new Uint8Array(bytes([100, 200, 300, 500, 900, 700])).buffer;
    const message = "The terrain file is not of format TER2, which this game reads.";
    expect(() => unpackTerrain(grid, old)).toThrow(message);
    expect(() => unpackTerrain(grid, file("TER1"))).toThrow(message);
    expect(() => unpackTerrain(grid, new ArrayBuffer(0))).toThrow(message);
  });
  it("rejects a file with fewer or more heights than the grid", () => {
    const message = "Terrain data does not match the manifest grid.";
    expect(() => unpackTerrain(grid, file("TER2", rows.slice(1)))).toThrow(message);
    expect(() => unpackTerrain(grid, file("TER2", [...rows, 1]))).toThrow(message);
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
