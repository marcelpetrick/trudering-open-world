// SPDX-License-Identifier: GPL-3.0-or-later
import { readDeltas } from "../deltas";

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

/** The first bytes of terrain.bin. An older file has plain heights and no name. */
const NAME = "TER2";

/**
 * The heights of terrain.bin as parseTerrain reads them. The file stores for each height how much it
 * differs from the one to the north, as a list of differences (REQ-073).
 */
export function unpackTerrain({ width, height }: TerrainGrid, file: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(file);
  if (new TextDecoder().decode(bytes.subarray(0, NAME.length)) !== NAME) {
    throw new Error(`The terrain file is not of format ${NAME}, which this game reads.`);
  }
  if (bytes.length !== NAME.length + 2 * width * height) {
    throw new Error("Terrain data does not match the manifest grid.");
  }
  // Every browser stores numbers with the low byte first, as parseTerrain expects.
  const heights = readDeltas(bytes, NAME.length, width * height);
  for (let at = width; at < heights.length; at++) {
    heights[at] = (heights[at] as number) + (heights[at - width] as number);
  }
  return heights.buffer;
}

/**
 * Wraps the heights (little-endian int16 per vertex) after checking they fit the grid. They count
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
