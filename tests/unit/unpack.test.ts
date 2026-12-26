// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-069: big world files are packed with gzip.
import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { unpack } from "../../src/unpack";

const text = "Größe 12 m ⚽";
const packed = () => new Response(gzipSync(text));

it("unpacks a file whose name ends with .gz", async () => {
  expect(await unpack(packed(), "terrain.bin.gz").text()).toBe(text);
});

it("leaves a plain file as it is", () => {
  const plain = new Response(text);
  expect(unpack(plain, "terrain.bin")).toBe(plain);
});

it("leaves a file that the browser has unpacked already", () => {
  // The preview server sends a .gz file with this header, so fetch decodes the body.
  const decoded = new Response(text, { headers: { "content-encoding": "gzip" } });
  expect(unpack(decoded, "terrain.bin.gz")).toBe(decoded);
});

it("gives an empty file for a packed one without content", async () => {
  const empty = unpack(new Response(null), "terrain.bin.gz");
  expect(empty.body).toBeNull();
  expect(await empty.text()).toBe("");
});
