// SPDX-License-Identifier: GPL-3.0-or-later
export interface Tree {
  x: number;
  z: number;
  /** Height in metres. */
  height: number;
  /** 0: conifer, 1: broadleaf. */
  kind: 0 | 1;
}

const RECORD = 8;

/** Reads trees.bin: per tree int16 x and z in decimetres, uint16 height in centimetres, uint8 kind, one pad byte. */
export function parseTrees(bytes: ArrayBuffer): Tree[] {
  if (bytes.byteLength % RECORD !== 0) throw new Error("Tree data has a partial record.");
  const data = new DataView(bytes);
  const trees: Tree[] = [];
  for (let offset = 0; offset < data.byteLength; offset += RECORD) {
    const kind = data.getUint8(offset + 6);
    if (kind !== 0 && kind !== 1) throw new Error(`Unknown tree kind ${kind}.`);
    trees.push({
      x: data.getInt16(offset, true) / 10,
      z: data.getInt16(offset + 2, true) / 10,
      height: data.getUint16(offset + 4, true) / 100,
      kind,
    });
  }
  return trees;
}
