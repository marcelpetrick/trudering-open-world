// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { execPath } from "node:process";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { compressGlb } from "../../pipeline/meshopt.mjs";

const extension = "EXT_meshopt_compression";
const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const binary = Buffer.concat([
  Buffer.from(positions.buffer),
  Buffer.from(new Uint16Array([0, 1, 2, 0]).buffer),
]);

// A one-triangle GLB laid out like pipeline/glb.py writes it: one packed accessor per view.
function sourceGlb() {
  const document = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: binary.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
      { buffer: 0, byteOffset: 36, byteLength: 6, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
  };
  const json = Buffer.from(JSON.stringify(document), "utf8");
  const jsonChunk = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(20);
  header.write("glTF", 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + jsonChunk.length + binary.length, 8);
  header.writeUInt32LE(jsonChunk.length, 12);
  header.write("JSON", 16);
  const binaryHeader = Buffer.alloc(8);
  binaryHeader.writeUInt32LE(binary.length, 0);
  binaryHeader.write("BIN\0", 4);
  return Buffer.concat([header, jsonChunk, binaryHeader, binary]);
}

async function checkCompressed(output) {
  assert.equal(output.toString("latin1", 0, 4), "glTF");
  assert.equal(output.readUInt32LE(8), output.length);
  const jsonLength = output.readUInt32LE(12);
  assert.equal(jsonLength % 4, 0);
  const document = JSON.parse(output.toString("utf8", 20, 20 + jsonLength));
  assert.deepEqual(document.extensionsUsed, [extension]);
  assert.deepEqual(document.extensionsRequired, [extension]);
  assert.deepEqual(document.buffers[1], {
    byteLength: binary.length,
    extensions: { [extension]: { fallback: true } },
  });
  assert.deepEqual(
    document.bufferViews.map((view) => view.buffer),
    [1, 1],
  );
  const codes = document.bufferViews.map((view) => view.extensions[extension]);
  assert.deepEqual(
    codes.map(({ buffer, mode, count, byteStride }) => [buffer, mode, count, byteStride]),
    [
      [0, "ATTRIBUTES", 3, 12],
      [0, "TRIANGLES", 3, 2],
    ],
  );
  assert.deepEqual(
    codes.map((code) => code.byteOffset),
    [0, codes[0].byteLength],
  );
  const compressedLength = codes[0].byteLength + codes[1].byteLength;
  assert.equal(document.buffers[0].byteLength, compressedLength);
  const chunkStart = 20 + jsonLength;
  assert.equal(
    output.readUInt32LE(chunkStart),
    compressedLength + ((4 - (compressedLength % 4)) % 4),
  );
  assert.equal(output.toString("latin1", chunkStart + 4, chunkStart + 8), "BIN\0");

  const compressed = output.subarray(chunkStart + 8);
  const decoded = Buffer.alloc(binary.length);
  await MeshoptDecoder.ready;
  for (const [k, view] of document.bufferViews.entries()) {
    const { byteOffset, byteLength, count, byteStride, mode } = codes[k];
    MeshoptDecoder.decodeGltfBuffer(
      decoded.subarray(view.byteOffset, view.byteOffset + view.byteLength),
      count,
      byteStride,
      compressed.subarray(byteOffset, byteOffset + byteLength),
      mode,
      "NONE",
    );
  }
  assert.deepEqual(new Float32Array(decoded.buffer, decoded.byteOffset, 9), positions);
  // The triangle codec may rotate the corners of a triangle; the winding stays.
  const triangle = [...new Uint16Array(decoded.buffer, decoded.byteOffset + 36, 3)].join(",");
  assert.ok(["0,1,2", "1,2,0", "2,0,1"].includes(triangle), triangle);
}

test("compressGlb encodes each view losslessly and keeps the source as fallback", async () => {
  await checkCompressed(await compressGlb(sourceGlb()));
});

test("the command line reads a GLB on stdin and writes the compressed GLB", async () => {
  const script = fileURLToPath(new URL("../../pipeline/meshopt.mjs", import.meta.url));
  const run = spawnSync(execPath, [script], { input: sourceGlb() });
  assert.equal(run.status, 0, run.stderr.toString());
  await checkCompressed(run.stdout);
  assert.deepEqual(run.stdout, await compressGlb(sourceGlb()));
});
