// SPDX-License-Identifier: GPL-3.0-or-later
import { Buffer } from "node:buffer";
import { stdin, stdout } from "node:process";
import { buffer } from "node:stream/consumers";
import { MeshoptEncoder } from "meshoptimizer/encoder";

const extension = "EXT_meshopt_compression";

// Compress every buffer view of a GLB with EXT_meshopt_compression; keep the original as fallback.
export async function compressGlb(input) {
  const jsonEnd = 20 + input.readUInt32LE(12);
  const document = JSON.parse(input.toString("utf8", 20, jsonEnd));
  const original = input.subarray(jsonEnd + 8);
  const chunks = [];
  let offset = 0;

  await MeshoptEncoder.ready;
  // The pipeline writes one tightly packed accessor per view.
  for (const { bufferView, count } of document.accessors) {
    const view = document.bufferViews[bufferView];
    const byteStride = view.byteLength / count;
    const mode = view.target === 34963 ? "TRIANGLES" : "ATTRIBUTES";
    const bytes = original.subarray(view.byteOffset, view.byteOffset + view.byteLength);
    const encoded = MeshoptEncoder.encodeGltfBuffer(bytes, count, byteStride, mode);
    view.buffer = 1;
    view.extensions = {
      [extension]: {
        buffer: 0,
        byteOffset: offset,
        byteLength: encoded.length,
        byteStride,
        mode,
        count,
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
