// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  groundPatches,
  isFormat2,
  materialRole,
  repackTrees,
  tileRects,
  tilesNear,
} from "../../../src/look/format2";

describe("isFormat2", () => {
  it("requires all format 2 files before interpreting the packed tree data", () => {
    const tiles = { size: 512, px: 1280, xMin: -1100, zMin: -1100, files: [] };
    const files = { landclass: "l.png", treeClasses: "classes.bin" };
    expect(isFormat2({ format: 2, groundTiles: tiles, files })).toBe(true);
    expect(() => isFormat2({ format: 2, files })).toThrow("groundTiles");
    expect(() =>
      isFormat2({ format: 2, groundTiles: tiles, files: { treeClasses: "c.bin" } }),
    ).toThrow("landclass");
    expect(() =>
      isFormat2({ format: 2, groundTiles: tiles, files: { landclass: "l.png" } }),
    ).toThrow("treeClasses");
    expect(() => isFormat2({ format: 3, files: {} })).toThrow("Unsupported world format 3");
    expect(isFormat2({ format: 1, groundTiles: tiles, files })).toBe(false);
    expect(isFormat2({ files: {} })).toBe(false);
  });
});

describe("repackTrees", () => {
  it("joins 6-byte tree records and the class bytes into the 8-byte legacy records", () => {
    const records = new DataView(new ArrayBuffer(12));
    records.setInt16(0, -15, true);
    records.setInt16(2, 32767, true);
    records.setUint16(4, 2500, true);
    records.setInt16(6, 7, true);
    records.setInt16(8, -32768, true);
    records.setUint16(10, 65535, true);
    const out = new DataView(repackTrees(records.buffer, new Uint8Array([1, 0]).buffer));
    expect(out.byteLength).toBe(16);
    expect([out.getInt16(0, true), out.getInt16(2, true), out.getUint16(4, true)]).toEqual([
      -15, 32767, 2500,
    ]);
    expect([out.getUint8(6), out.getUint8(7)]).toEqual([1, 0]);
    expect([out.getInt16(8, true), out.getInt16(10, true), out.getUint16(12, true)]).toEqual([
      7, -32768, 65535,
    ]);
    expect([out.getUint8(14), out.getUint8(15)]).toEqual([0, 0]);
  });

  it("rejects a partial record or a class count that does not match", () => {
    expect(() => repackTrees(new ArrayBuffer(7), new ArrayBuffer(1))).toThrow("partial record");
    expect(() => repackTrees(new ArrayBuffer(12), new ArrayBuffer(1))).toThrow("2 trees but 1");
  });
});

describe("tileRects", () => {
  it("places tile i_j at xMin + size * i and zMin + size * j", () => {
    const rects = tileRects({
      size: 512,
      px: 1280,
      xMin: -1100,
      zMin: -1000,
      files: ["ground/0_0.webp", "ground/4_1.webp"],
    });
    expect(rects).toEqual([
      { file: "ground/0_0.webp", i: 0, j: 0, x0: -1100, z0: -1000, size: 512 },
      { file: "ground/4_1.webp", i: 4, j: 1, x0: 948, z0: -488, size: 512 },
    ]);
  });

  it("takes a name with the short hash of its release (REQ-080)", () => {
    const files = ["ground/3_12.webp?v=1_2a.b4"];
    const [rect] = tileRects({ size: 10, px: 1, xMin: 0, zMin: 0, files });
    expect(rect).toMatchObject({ file: files[0], i: 3, j: 12 });
  });

  it("rejects a file name without column and row", () => {
    const tiles = { size: 512, px: 1280, xMin: 0, zMin: 0, files: ["ground/a.webp"] };
    expect(() => tileRects(tiles)).toThrow("ground/a.webp");
  });
});

describe("tilesNear", () => {
  const rects = tileRects({
    size: 100,
    px: 10,
    xMin: 0,
    zMin: 0,
    files: ["t/0_0.w", "t/1_0.w", "t/0_1.w", "t/3_3.w"],
  });

  it("returns tiles whose square lies within the radius of the point", () => {
    expect(tilesNear(rects, 50, 50, 10).map(({ file }) => file)).toEqual(["t/0_0.w"]);
    expect(tilesNear(rects, 50, 50, 50).map(({ file }) => file)).toEqual([
      "t/0_0.w",
      "t/1_0.w",
      "t/0_1.w",
    ]);
    // The corner of tile 3_3 is (300, 300): 50 * sqrt(2) = 70.7 m from (250, 250).
    expect(tilesNear(rects, 250, 250, 70).map(({ file }) => file)).toEqual([]);
    expect(tilesNear(rects, 250, 250, 71).map(({ file }) => file)).toEqual(["t/3_3.w"]);
  });
});

describe("materialRole", () => {
  it("maps the format 2 material names and treats any other name as unknown", () => {
    expect(materialRole("Walls")).toBe("walls");
    expect(materialRole("Roofs")).toBe("roofs");
    expect(materialRole("Plinths")).toBe("plinths");
    expect(materialRole("Walls.001")).toBe("unknown");
    expect(materialRole("")).toBe("unknown");
  });
});

describe("groundPatches", () => {
  it("cuts the vertex grid into patches of a given cell count, the last one shorter", () => {
    expect(groundPatches(6, 4, 2)).toEqual([
      { col: 0, row: 0, cols: 2, rows: 2 },
      { col: 2, row: 0, cols: 2, rows: 2 },
      { col: 4, row: 0, cols: 1, rows: 2 },
      { col: 0, row: 2, cols: 2, rows: 1 },
      { col: 2, row: 2, cols: 2, rows: 1 },
      { col: 4, row: 2, cols: 1, rows: 1 },
    ]);
  });

  it("cuts patches that are wider than they are high", () => {
    expect(groundPatches(6, 4, 5, 2)).toEqual([
      { col: 0, row: 0, cols: 5, rows: 2 },
      { col: 0, row: 2, cols: 5, rows: 1 },
    ]);
  });

  it("returns one patch for a grid smaller than a patch", () => {
    expect(groundPatches(2, 2, 128)).toEqual([{ col: 0, row: 0, cols: 1, rows: 1 }]);
  });
});
