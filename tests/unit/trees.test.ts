// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { parseTrees } from "../../src/game/trees";

function record(x: number, z: number, height: number, kind: number) {
  const data = new DataView(new ArrayBuffer(8));
  data.setInt16(0, x, true);
  data.setInt16(2, z, true);
  data.setUint16(4, height, true);
  data.setUint8(6, kind);
  return new Uint8Array(data.buffer);
}
function join(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.length * 8);
  parts.forEach((part, index) => out.set(part, index * 8));
  return out.buffer;
}

describe("parseTrees", () => {
  it("reads position (dm), height (cm) and kind of each record", () => {
    expect(parseTrees(join(record(-125, 33, 1850, 0), record(7, -9990, 420, 1)))).toEqual([
      { x: -12.5, z: 3.3, height: 18.5, kind: 0 },
      { x: 0.7, z: -999, height: 4.2, kind: 1 },
    ]);
  });
  it("names the species of class bytes from 2 on", () => {
    expect(parseTrees(join(record(10, 20, 900, 13)))).toEqual([
      { x: 1, z: 2, height: 9, kind: 0, variant: 11 },
    ]);
  });
  it("returns no trees for empty data", () => {
    expect(parseTrees(new ArrayBuffer(0))).toEqual([]);
  });
  it("rejects a partial record", () => {
    expect(() => parseTrees(new ArrayBuffer(12))).toThrow("Tree data has a partial record.");
  });
  it("rejects an unknown kind", () => {
    expect(() => parseTrees(join(record(0, 0, 100, 99)))).toThrow("Unknown tree kind 99.");
  });
});
