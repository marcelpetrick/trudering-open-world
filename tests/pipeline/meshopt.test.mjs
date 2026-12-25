// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the houses packed with rounded places and wall coordinates (D-034).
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
  return packGlb(document, binary);
}

function packGlb(document, binary) {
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

test("compressGlb encodes a view without a role losslessly and keeps the source as fallback", async () => {
  await checkCompressed(await compressGlb(sourceGlb()));
});

test("the command line reads a GLB on stdin and writes the compressed GLB", async () => {
  const script = fileURLToPath(new URL("../../pipeline/meshopt.mjs", import.meta.url));
  const run = spawnSync(execPath, [script], { input: sourceGlb() });
  assert.equal(run.status, 0, run.stderr.toString());
  await checkCompressed(run.stdout);
  assert.deepEqual(run.stdout, await compressGlb(sourceGlb()));
});

// Places far from the middle of the world, as the walls of a house at its west edge.
const places = new Float32Array([-3324.123, 12.345, 1573.987, -3312.5, 7.25, -1868, 0, 0, 0.001]);
// The windows of a wall are counted from its width: 4.4998 m has one, 4.5 m has two.
const wallMetres = new Float32Array([4.5002, 7.8915, 1211.456, 0, 4.4998, 4.4998]);
const keys = new Float32Array([14409505, 14409505.5, 0.1]);

/** A GLB with the attributes of a wall; each buffer view holds one of them. */
function wallGlb() {
  const parts = [places, keys, wallMetres, new Uint16Array([0, 1, 2])];
  let byteOffset = 0;
  const bufferViews = parts.map(({ byteLength }, index) => {
    const view = { buffer: 0, byteOffset, byteLength, target: index === 3 ? 34963 : 34962 };
    byteOffset += byteLength;
    return view;
  });
  const float = { componentType: 5126, count: 3 };
  return packGlb(
    {
      asset: { version: "2.0" },
      buffers: [{ byteLength: byteOffset }],
      bufferViews,
      accessors: [
        {
          bufferView: 0,
          ...float,
          type: "VEC3",
          min: [-3324.123, 0, -1868],
          max: [0, 12.345, 1573.987],
        },
        { bufferView: 1, ...float, type: "SCALAR" },
        { bufferView: 2, ...float, type: "VEC2" },
        { bufferView: 3, componentType: 5123, count: 3, type: "SCALAR" },
      ],
      meshes: [
        { primitives: [{ attributes: { POSITION: 0, _BUILDING: 1, TEXCOORD_0: 2 }, indices: 3 }] },
      ],
    },
    Buffer.concat(parts.map((part) => Buffer.from(part.buffer))),
  );
}

test("places keep 2 mm and wall coordinates 8 mm; every other attribute is exact", async () => {
  const output = await compressGlb(wallGlb());
  const jsonEnd = 20 + output.readUInt32LE(12);
  const document = JSON.parse(output.toString("utf8", 20, jsonEnd));
  const codes = document.bufferViews.map((view) => view.extensions[extension]);
  assert.deepEqual(
    codes.map(({ filter }) => filter),
    ["EXPONENTIAL", undefined, "EXPONENTIAL", undefined],
  );
  await MeshoptDecoder.ready;
  const read = ({ byteOffset, byteLength, count, byteStride, mode, filter }) => {
    const decoded = new Uint8Array(count * byteStride);
    const start = jsonEnd + 8 + byteOffset;
    const source = output.subarray(start, start + byteLength);
    MeshoptDecoder.decodeGltfBuffer(decoded, count, byteStride, source, mode, filter);
    return new Float32Array(decoded.buffer);
  };
  const [position, building, wall] = codes.slice(0, 3).map(read);
  const error = (after, before) =>
    Math.max(...after.map((value, i) => Math.abs(value - before[i])));
  assert.ok(error(position, places) <= 0.002, `${error(position, places)} m`);
  assert.ok(error(position, places) > 0);
  assert.ok(error(wall, wallMetres) <= 0.008, `${error(wall, wallMetres)} m`);
  // Rounded down along the wall, so no wall reaches the width of one more window; not up the wall.
  assert.deepEqual([...wall], [4.5, 7.8916015625, 1211.453125, 0, 4.4921875, 4.5]);
  assert.deepEqual(building, keys);
  // The limits are those of the places that the game gets; three.js takes its culling box from them.
  const [{ min, max }] = document.accessors;
  for (const axis of [0, 1, 2]) {
    const values = [position[axis], position[axis + 3], position[axis + 6]];
    assert.deepEqual([min[axis], max[axis]], [Math.min(...values), Math.max(...values)]);
  }
  assert.equal(document.accessors[2].min, undefined);
});
