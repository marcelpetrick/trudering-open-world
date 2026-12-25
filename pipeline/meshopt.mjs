// SPDX-License-Identifier: GPL-3.0-or-later
import { Buffer } from "node:buffer";
import { stdin, stdout } from "node:process";
import { buffer } from "node:stream/consumers";
import { MeshoptDecoder } from "meshoptimizer/decoder";
import { MeshoptEncoder } from "meshoptimizer/encoder";

const extension = "EXT_meshopt_compression";
// Bits that each attribute keeps. In a world of 4.4 km a place is at most 2 mm off, and a wall
// coordinate (metres along and up the wall) at most 8 mm. Every other attribute stays exact.
const filterBits = { POSITION: 21, TEXCOORD_0: 19 };
// The game counts the windows of a wall from its width, and many walls are a few tenths of a
// millimetre narrower than a full window. So the metres along a wall go down to a multiple of
// 1/128 m; rounded to the nearest one, such a wall would get another window. The metres up the wall
// tell the game the base of the house, so they keep half a millimetre.
const roundWall = (value, index) =>
  index % 2 === 0 ? Math.floor(value * 128) / 128 : Math.round(value * 1024) / 1024;

/** The bits to keep, by accessor. */
function accessorBits({ meshes = [] }) {
  const bits = new Map();
  for (const { primitives } of meshes) {
    for (const { attributes } of primitives) {
      for (const [name, accessor] of Object.entries(attributes)) {
        if (name in filterBits) bits.set(accessor, filterBits[name]);
      }
    }
  }
  return bits;
}

/** The lowest and the highest value of each component. */
function limits(values, size) {
  const min = Array(size).fill(Infinity);
  const max = Array(size).fill(-Infinity);
  for (const [i, value] of values.entries()) {
    min[i % size] = Math.min(min[i % size], value);
    max[i % size] = Math.max(max[i % size], value);
  }
  return { min, max };
}

// Compress every buffer view of a GLB with EXT_meshopt_compression; keep the original as fallback.
export async function compressGlb(input) {
  const jsonEnd = 20 + input.readUInt32LE(12);
  const document = JSON.parse(input.toString("utf8", 20, jsonEnd));
  const original = input.subarray(jsonEnd + 8);
  const chunks = [];
  let offset = 0;

  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const bits = accessorBits(document);
  // The pipeline writes one tightly packed accessor per view.
  for (const [index, accessor] of document.accessors.entries()) {
    const { bufferView, count } = accessor;
    const view = document.bufferViews[bufferView];
    const byteStride = view.byteLength / count;
    const mode = view.target === 34963 ? "TRIANGLES" : "ATTRIBUTES";
    const bytes = original.subarray(view.byteOffset, view.byteOffset + view.byteLength);
    const kept = bits.get(index);
    const filter = kept && "EXPONENTIAL";
    const values = filter && new Float32Array(Uint8Array.from(bytes).buffer);
    // All numbers of a component share one exponent, so the steps are as wide everywhere.
    const source = filter
      ? MeshoptEncoder.encodeFilterExp(
          kept === filterBits.TEXCOORD_0 ? values.map(roundWall) : values,
          count,
          byteStride,
          kept,
          "SharedComponent",
        )
      : bytes;
    const encoded = MeshoptEncoder.encodeGltfBuffer(source, count, byteStride, mode);
    if (filter && accessor.min) {
      const decoded = new Uint8Array(view.byteLength);
      MeshoptDecoder.decodeGltfBuffer(decoded, count, byteStride, encoded, mode, filter);
      Object.assign(accessor, limits(new Float32Array(decoded.buffer), byteStride / 4));
    }
    view.buffer = 1;
    view.extensions = {
      [extension]: {
        buffer: 0,
        byteOffset: offset,
        byteLength: encoded.length,
        byteStride,
        mode,
        count,
        // JSON leaves an undefined entry out.
        filter,
      },
    };
    chunks.push(encoded);
    offset += encoded.length;
  }
  document.extensionsUsed = [extension];
  document.extensionsRequired = [extension];
  document.buffers = [
    { byteLength: offset },
    { ...document.buffers[0], extensions: { [extension]: { fallback: true } } },
  ];

  const json = Buffer.from(JSON.stringify(document), "utf8");
  const jsonPadding = Buffer.alloc((4 - (json.length % 4)) % 4, 0x20);
  const binaryPadding = Buffer.alloc((4 - (offset % 4)) % 4);
  const header = Buffer.from(input.subarray(0, 20));
  const binaryHeader = Buffer.from(input.subarray(jsonEnd, jsonEnd + 8));
  header.writeUInt32LE(28 + json.length + jsonPadding.length + offset + binaryPadding.length, 8);
  header.writeUInt32LE(json.length + jsonPadding.length, 12);
  binaryHeader.writeUInt32LE(offset + binaryPadding.length, 0);
  return Buffer.concat([header, json, jsonPadding, binaryHeader, ...chunks, binaryPadding]);
}

// Command line: GLB on stdin, compressed GLB on stdout (pipeline/glb.py calls it).
if (import.meta.main) stdout.write(await compressGlb(await buffer(stdin)));
