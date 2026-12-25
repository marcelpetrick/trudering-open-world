// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
/** The shipped files of the world for tests, unpacked as the game reads them (src/unpack.ts). */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { unpackTerrain, type TerrainGrid } from "../../src/game/terrainHeight";

const folder = new URL("../../web/public/world/turnerschule/", import.meta.url);

export function worldFile(name: string): ArrayBuffer {
  const file = readFileSync(new URL(name, folder));
  const bytes = name.endsWith(".gz") ? gunzipSync(file) : file;
  return Uint8Array.from(bytes).buffer;
}

/** The heights of the ground, as parseTerrain reads them. */
export const worldTerrain = (grid: TerrainGrid): ArrayBuffer =>
  unpackTerrain(grid, worldFile("terrain.bin.gz"));

export const worldJson = (name: string): unknown =>
  JSON.parse(new TextDecoder().decode(worldFile(name)));
