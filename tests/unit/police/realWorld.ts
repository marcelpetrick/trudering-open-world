// SPDX-License-Identifier: GPL-3.0-or-later
/** The shipped world as the game builds it for cars: lanes, houses, trees, fences and posts. */
import { createWorldCarGrid, withPosts } from "../../../src/car/collision";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { parseTrees } from "../../../src/game/trees";
import { readWorldArea, type WorldShape } from "../../../src/game/worldArea";
import { repackTrees } from "../../../src/look/format2";
import { parseRoadGraph } from "../../../src/npc/graph";
import { parseStreetLife } from "../../../src/street";
import { createBreakables } from "../../../src/street/breakables";
import { withParkedCars } from "../../../src/street/parkedCars";
import { collectPosts } from "../../../src/street/posts";
import { worldFile as binary, worldJson as json } from "../worldFile";

export function loadRealWorld() {
  const manifest = json("manifest.json") as WorldShape & { spawn: { car: number[] } };
  const street = parseStreetLife(json("streetlife.json"));
  const rings = parseCollision(binary("collision.bin.gz"));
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
