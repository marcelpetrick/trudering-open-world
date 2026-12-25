// SPDX-License-Identifier: GPL-3.0-or-later
// World format 2 (pipeline 0.4.x): ground tiles, land-class mask, split tree classes, and
// buildings with "Walls", "Roofs" and "Plinths" materials.

/** manifest.groundTiles: 0.4 m/px orthophoto tiles, named ground/<column>_<row>.webp. */
export interface GroundTiles {
  size: number;
  px: number;
  xMin: number;
  zMin: number;
  files: string[];
}

/** One ground tile and the world square it covers (x east, z south, metres). */
export interface TileRect {
  file: string;
  i: number;
  j: number;
  x0: number;
  z0: number;
  size: number;
}

export interface Patch {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/** The parts of a manifest that tell format 2 apart. */
interface FormatHint {
  format?: number;
  groundTiles?: GroundTiles;
  files: Record<string, string | undefined>;
}

export function isFormat2(manifest: FormatHint): manifest is FormatHint & {
  groundTiles: GroundTiles;
  files: { landclass: string; treeClasses: string };
} {
  if (manifest.format === undefined || manifest.format === 1) return false;
  if (manifest.format !== 2) throw new Error(`Unsupported world format ${manifest.format}.`);
  if (!manifest.groundTiles) throw new Error("World format 2 requires groundTiles.");
  if (!manifest.files.landclass) throw new Error("World format 2 requires files.landclass.");
  if (!manifest.files.treeClasses) throw new Error("World format 2 requires files.treeClasses.");
  return true;
}

const RECORD = 6;
const LEGACY_RECORD = 8;

/**
 * Joins trees.bin (int16 x, int16 z in dm, uint16 height in cm per tree) and
 * tree-landclass.bin (one class byte per tree) into the legacy 8-byte records
 * (the same fields, the class byte and one pad byte) that parseTrees reads.
 */
export function repackTrees(records: ArrayBuffer, classes: ArrayBuffer): ArrayBuffer {
  if (records.byteLength % RECORD !== 0) throw new Error("Tree data has a partial record.");
  const count = records.byteLength / RECORD;
  if (classes.byteLength !== count) {
    throw new Error(`Tree data has ${count} trees but ${classes.byteLength} classes.`);
  }
  const source = new Uint8Array(records);
  const kinds = new Uint8Array(classes);
  const out = new Uint8Array(count * LEGACY_RECORD);
  for (let tree = 0; tree < count; tree++) {
    out.set(source.subarray(tree * RECORD, tree * RECORD + RECORD), tree * LEGACY_RECORD);
    out[tree * LEGACY_RECORD + RECORD] = kinds[tree] as number;
  }
  return out.buffer;
}

/** The world square of every ground tile, in manifest order. */
export function tileRects(tiles: GroundTiles): TileRect[] {
  return tiles.files.map((file) => {
    const match = /(\d+)_(\d+)\.[a-z]+(?:\?|$)/.exec(file);
    if (!match) throw new Error(`Ground tile ${file} has no column_row name.`);
    const i = Number(match[1]);
    const j = Number(match[2]);
    return {
      file,
      i,
      j,
      x0: tiles.xMin + tiles.size * i,
      z0: tiles.zMin + tiles.size * j,
      size: tiles.size,
    };
  });
}

/** Tiles whose square has a point within `radius` metres of (x, z). */
export function tilesNear(rects: readonly TileRect[], x: number, z: number, radius: number) {
  return rects.filter((rect) => {
    const dx = Math.max(rect.x0 - x, 0, x - rect.x0 - rect.size);
    const dz = Math.max(rect.z0 - z, 0, z - rect.z0 - rect.size);
    return Math.hypot(dx, dz) <= radius;
  });
}

export type MaterialRole = "walls" | "roofs" | "plinths" | "unknown";

/** The building part a format 2 material name stands for. */
export function materialRole(name: string): MaterialRole {
  if (name === "Walls") return "walls";
  if (name === "Roofs") return "roofs";
  if (name === "Plinths") return "plinths";
  return "unknown";
}

/**
 * Cuts a terrain grid of width × height vertices into patches of at most `across` × `down`
 * cells, row by row from the north-west corner. `first` is where the first cuts are, if the first
 * patches are smaller than the others.
 */
export function groundPatches(
  width: number,
  height: number,
  across: number,
  down = across,
  first: Cut = { col: 0, row: 0 },
): Patch[] {
  const columns = spans(width - 1, across, first.col);
  return spans(height - 1, down, first.row).flatMap(([row, rows]) =>
    columns.map(([col, cols]) => ({ col, row, cols, rows })),
  );
}

type Cut = Pick<Patch, "col" | "row">;

/** Start and length of the parts of at most `most` cells; the first ends at `cut` if that is not 0. */
function spans(cells: number, most: number, cut: number): [start: number, length: number][] {
  const parts: [number, number][] = [];
  for (let start = 0, end = cut || most; start < cells; start = end, end += most) {
    parts.push([start, Math.min(end, cells) - start]);
  }
  return parts;
}

/**
 * Where to cut the grid first, so that all cuts follow the edges of the tiles. A patch shows one
 * tile only, and the terrain may begin in the middle of a tile (REQ-069).
 */
export function firstCut(
  { step, xMin, zMin }: Readonly<Record<"step" | "xMin" | "zMin", number>>,
  [tile]: readonly TileRect[],
  [across, down]: readonly [number, number],
): Cut {
  if (!tile) return { col: 0, row: 0 };
  const after = (distance: number, most: number) => (((distance / step) % most) + most) % most;
  return { col: after(tile.x0 - xMin, across), row: after(tile.z0 - zMin, down) };
}
