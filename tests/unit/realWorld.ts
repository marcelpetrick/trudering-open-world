// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
/** The shipped map as the game reads it, for the tests of jumps and ramps (REQ-067). */
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { createWorldCarGrid, isBlocked, withPosts } from "../../src/car/collision";
import { parseCollision } from "../../src/game/collision";
import { parseTerrain } from "../../src/game/terrainHeight";
import { parseTrees } from "../../src/game/trees";
import { readWorldArea } from "../../src/game/worldArea";
import { repackTrees } from "../../src/look/format2";
import { parseRoadGraph } from "../../src/npc/graph";
import { parseRoads } from "../../src/roads/format";
import { createRoadQueries, surfaceHeight } from "../../src/roads/height";
import { createBreakables } from "../../src/street/breakables";
import { withParkedCars } from "../../src/street/parkedCars";
import type { StreetLifeData } from "../../src/street/furniture";
import type { Manifest } from "../../src/world";
import { worldFile, worldJson, worldTerrain } from "./worldFile";

const folder = new URL("../../web/public/world/turnerschule/", import.meta.url);
const bytes = (name: string) => readFileSync(new URL(name, folder));

/** The pixels of an 8-bit grey PNG, row by row (all five row filters). */
export function greyPixels(name: string): { width: number; height: number; data: Uint8Array } {
  const png = bytes(name);
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  if (png[24] !== 8 || png[25] !== 0) throw new Error(`${name} is not an 8-bit grey PNG`);
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT")
      parts.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const data = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (width + 1)];
    for (let column = 0; column < width; column++) {
      const left = column > 0 ? (data[row * width + column - 1] as number) : 0;
      const up = row > 0 ? (data[(row - 1) * width + column] as number) : 0;
      const corner = row > 0 && column > 0 ? (data[(row - 1) * width + column - 1] as number) : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const guess = left + up - corner;
        const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      data[row * width + column] = (raw[row * (width + 1) + 1 + column] as number) + add;
    }
  }
  return { width, height, data };
}

export function loadRealWorld() {
  const manifest = worldJson("manifest.json") as Manifest;
  const field = parseTerrain(manifest.terrain, worldTerrain(manifest.terrain));
  const roads = createRoadQueries(
    parseRoads(worldFile(manifest.files.roads as string)).meshes,
    field,
  );
  const groundAt = surfaceHeight(roads.heightAt, field);
  const classes = worldFile(manifest.files.treeClasses as string);
  const trees = parseTrees(repackTrees(worldFile(manifest.files.trees), classes));
  const street = worldJson(manifest.files.streetlife as string) as StreetLifeData;
  const posts = street.lamps.map(([x, z]) => ({ x, z, radius: 0.06 }));
  const breakables = createBreakables({
    grid: withPosts(
      withParkedCars(
        createWorldCarGrid(parseCollision(worldFile(manifest.files.collision)), trees),
        street.parkedCars,
      ),
      posts,
    ),
    street,
    trees,
    groundAt,
  });
  const area = readWorldArea(manifest);
  const [x, , z] = manifest.spawn.car;
  return {
    manifest,
    area,
    groundAt,
    surfaceAt: roads.surfaceAt,
    grid: breakables.grid,
    graph: parseRoadGraph(worldJson("roadgraph.json")),
    trees,
    street,
    start: { x, z },
    isFree: (px: number, pz: number, heading: number, length: number, width: number) =>
      !isBlocked(
        breakables.grid,
        { x: px, z: pz, heading, speed: 0, steerAngle: 0 },
        { length, width, crushes: false },
      ),
  };
}
