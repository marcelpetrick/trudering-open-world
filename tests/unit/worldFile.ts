// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
/** The shipped files of the world for tests, unpacked as the game reads them (src/unpack.ts). */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const folder = new URL("../../web/public/world/turnerschule/", import.meta.url);

export function worldFile(name: string): ArrayBuffer {
  const file = readFileSync(new URL(name, folder));
  const bytes = name.endsWith(".gz") ? gunzipSync(file) : file;
  return Uint8Array.from(bytes).buffer;
}

export const worldJson = (name: string): unknown =>
  JSON.parse(new TextDecoder().decode(worldFile(name)));
