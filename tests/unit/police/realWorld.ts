// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
/** The shipped world as the game builds it for cars: lanes, houses, trees, fences and posts. */
import { readFileSync } from "node:fs";
import { createWorldCarGrid, withPosts } from "../../../src/car/collision";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { parseTrees } from "../../../src/game/trees";
import { readWorldArea, type WorldShape } from "../../../src/game/worldArea";
import { repackTrees } from "../../../src/look/format2";
import { parseRoadGraph } from "../../../src/npc/graph";
import { createBreakables } from "../../../src/street/breakables";
import type { StreetLifeData } from "../../../src/street/furniture";
import { withParkedCars } from "../../../src/street/parkedCars";
import { collectPosts } from "../../../src/street/posts";

const folder = new URL("../../../web/public/world/turnerschule/", import.meta.url);
const json = (name: string): unknown => JSON.parse(readFileSync(new URL(name, folder), "utf8"));
function binary(name: string) {
  const bytes = readFileSync(new URL(name, folder));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export function loadRealWorld() {
  const manifest = json("manifest.json") as WorldShape & { spawn: { car: number[] } };
  const street = json("streetlife.json") as StreetLifeData;
  const rings = parseCollision(binary("collision.bin"));
  const trees = parseTrees(repackTrees(binary("trees.bin"), binary("tree-landclass.bin")));
  const cars = withParkedCars(createWorldCarGrid(rings, trees), street.parkedCars);
  const posted = withPosts(cars, collectPosts(street, []));
  const breakables = createBreakables({ grid: posted, street, trees, groundAt: () => 0 });
  return {
    graph: parseRoadGraph(json("roadgraph.json")),
    grid: breakables.grid,
    breakables,
    street,
    rings,
    trees,
    collider: createCollider(rings, trees),
    contains: readWorldArea(manifest).contains,
    carSpawn: manifest.spawn.car,
  };
}
