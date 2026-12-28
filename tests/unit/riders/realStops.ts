// SPDX-License-Identifier: GPL-3.0-or-later
/** The bus stops of the shipped map, and what the search of the places asks about it (REQ-090). */
import { parseTerrain } from "../../../src/game/terrainHeight";
import { createRoads } from "../../../src/police/route";
import { clearOfWalls } from "../../../src/police/space";
import type { PlaceWorld } from "../../../src/riders/places";
import { createStops } from "../../../src/riders/stops";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries } from "../../../src/roads/height";
import { createFenceBetween } from "../../../src/street/fenceBetween";
import type { Manifest } from "../../../src/world";
import { loadRealWorld } from "../police/realWorld";
import { worldFile, worldJson, worldTerrain } from "../worldFile";

export function loadRealStops() {
  const { graph, grid, street, carSpawn } = loadRealWorld();
  const { files, terrain } = worldJson("manifest.json") as Manifest;
  const field = parseTerrain(terrain, worldTerrain(terrain));
  const { surfaceAt } = createRoadQueries(
    parseRoads(worldFile(files.roads as string)).meshes,
    field,
  );
  const world: PlaceWorld = {
    graph,
    free: (x, z, half) => clearOfWalls(grid, { x, z, heading: 0 }, 0, { long: half, wide: half }),
    surfaceAt,
  };
  const stops = createStops(street.busStops, createRoads(graph), graph.lanes);
  const [x, , z] = carSpawn as [number, number, number];
  const fenceBetween = createFenceBetween(street, () => []);
  return { world, stops, sites: street.busStops, start: { x, z }, fenceBetween };
}
