// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the buffers of the streets have room for the densest places of the shipped map, so no
// picture waits for the upload of a whole buffer.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { parseRoads, type RoadMaterial } from "../../../src/roads/format";
import { ROAD_FADE } from "../../../src/roads/materials";
import { createRoads, ROAD_KEEP, ROAD_VIEW_CELL, roadTiles } from "../../../src/roads/mesh";
import { streetRoom } from "../../../src/roads/surface";

const world = new URL("../../../web/public/world/turnerschule/", import.meta.url);
const unpacked = (name: string) => {
  const { buffer, byteOffset, byteLength } = gunzipSync(readFileSync(new URL(name, world)));
  return buffer.slice(byteOffset, byteOffset + byteLength);
};
const manifest = JSON.parse(readFileSync(new URL("manifest.json", world), "utf8")) as {
  terrain: TerrainGrid;
  spawn: { player: [number, number, number] };
};

describe("the room for the streets of the shipped map", () => {
  const ground = parseTerrain(manifest.terrain, unpacked("terrain.bin.gz"));
  const tiles = [...roadTiles(parseRoads(unpacked("roads.bin.gz"))).values()];
  /** Vertices and index values of one surface on the tiles within `reach` metres. */
  const work = (material: RoadMaterial, x: number, z: number, reach: number) => {
    const sum = { vertices: 0, values: 0 };
    for (const { bounds, meshes, edges } of tiles) {
      const [left, top, right, bottom] = bounds;
      const away = Math.hypot(Math.max(left - x, x - right, 0), Math.max(top - z, z - bottom, 0));
      if (away > reach) continue;
      const own = meshes.filter((mesh) => mesh.material === material);
      const kerbs = material === "concrete" ? edges : [];
      for (const { positions, index } of createRoads({ meshes: own, edges: kerbs }, ground)) {
        sum.vertices += positions.length / 3;
        sum.values += index.length;
      }
    }
    return sum;
  };

  // The densest places, found by a count around every 32 m of the map on 2026-12-25.
  it.each([
    ["asphalt", -516, -148],
    ["concrete", -516, -148],
    ["paving", -308, -308],
    ["grass", -2308, -908],
    ["paint", -2276, 92],
  ] as const)("holds the %s of its densest place, with a tenth to spare", (material, x, z) => {
    const [spawnX, , spawnZ] = manifest.spawn.player;
    const start = work(material, spawnX, spawnZ, ROAD_FADE.end);
    const most = work(material, x, z, ROAD_KEEP + ROAD_VIEW_CELL);
    const room = streetRoom(material);
    expect(1.1 * most.vertices).toBeLessThan(room * start.vertices);
    expect(1.1 * most.values).toBeLessThan(room * start.values);
  });
});
