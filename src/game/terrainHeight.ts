// SPDX-License-Identifier: GPL-3.0-or-later
/** Terrain grid from the manifest: vertices row by row, the first row in the north. */
export interface TerrainGrid {
  width: number;
  height: number;
  /** Distance between vertices in metres. */
  step: number;
  xMin: number;
  zMin: number;
  /** Metres per stored unit (0.01: centimetres). */
  heightUnit: number;
}

export interface HeightField {
  grid: TerrainGrid;
  data: DataView;
}

/**
 * Wraps terrain.bin (little-endian int16 per vertex) after checking it fits the grid. Heights count
 * from the lowest ground of the first two circles; a later circle may lie lower (REQ-069).
 */
export function parseTerrain(grid: TerrainGrid, bytes: ArrayBuffer): HeightField {
  if (grid.width < 2 || grid.height < 2) {
    throw new Error("Terrain grid needs at least 2 × 2 vertices.");
  }
  if (bytes.byteLength !== grid.width * grid.height * 2) {
    throw new Error("Terrain data does not match the manifest grid.");
  }
  return { grid, data: new DataView(bytes) };
}

/** Height in metres of the vertex in column col and row row. */
export function vertexHeight(field: HeightField, col: number, row: number): number {
  const { width, heightUnit } = field.grid;
  return field.data.getInt16(2 * (row * width + col), true) * heightUnit;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** Ground height in metres at (x, z), interpolated bilinearly; outside the grid the edge holds. */
export function heightAt(field: HeightField, x: number, z: number): number {
  const { width, height, step, xMin, zMin } = field.grid;
  const col = clamp((x - xMin) / step, 0, width - 1);
  const row = clamp((z - zMin) / step, 0, height - 1);
  const left = Math.min(Math.floor(col), width - 2);
  const top = Math.min(Math.floor(row), height - 2);
  const u = col - left;
  const v = row - top;
  const north = (1 - u) * vertexHeight(field, left, top) + u * vertexHeight(field, left + 1, top);
  const south =
    (1 - u) * vertexHeight(field, left, top + 1) + u * vertexHeight(field, left + 1, top + 1);
  return (1 - v) * north + v * south;
}
