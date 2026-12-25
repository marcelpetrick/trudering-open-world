// SPDX-License-Identifier: GPL-3.0-or-later
// The doors and rooms of the shipped world (REQ-065).
import { Mesh, MeshBasicMaterial, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { prepareLookBuildings } from "../../../src/look/buildings";
import { localStyles, type OsmRows } from "../../../src/look/houseRules";
import type { HouseStyles } from "../../../src/look/houseStyle";
import { parseShops } from "../../../src/missions/places";
import { terrainTriangleHeight } from "../../../src/roads/drape";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { worldFile, worldJson, worldTerrain } from "../worldFile";

/** The shipped walls as the game draws them, with the tags, the shops and the outlines. */
export async function loadHouses() {
  const manifest = worldJson("manifest.json") as { terrain: TerrainGrid };
  const field = parseTerrain(manifest.terrain, worldTerrain(manifest.terrain));
  const { facades, rows } = worldJson("building-appearance-osm.json.gz") as {
    facades: HouseStyles;
    rows: OsmRows;
  };
  const { scene } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(worldFile("buildings.glb.gz"), "");
  const plain = (name: string) => new MeshBasicMaterial({ name });
  const materials = { walls: plain("Walls"), roofs: plain("Roofs"), plinths: plain("Plinths") };
  const meshes: Object3D[] = prepareLookBuildings(
    scene,
    materials,
    localStyles(facades, rows),
    (x, z) => terrainTriangleHeight(field, x, z),
  );
  const mesh = meshes.find(
    (one) => one instanceof Mesh && one.material === materials.walls,
  ) as Mesh;
  const { insideFootprint } = createCollider(parseCollision(worldFile("collision.bin.gz")), []);
  return {
    mesh,
    tagOf: (building: number) => rows[building]?.[0] as string | null | undefined,
    places: parseShops(worldJson("shops.json")),
    inHouse: insideFootprint,
  };
}
