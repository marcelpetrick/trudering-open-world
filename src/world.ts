// SPDX-License-Identifier: GPL-3.0-or-later
import { Group, Mesh, MeshStandardMaterial, SRGBColorSpace, type Texture } from "three";
import { createWorldCarGrid } from "./car/collision";
import { createCollider, parseCollision } from "./game/collision";
import { heightAt, parseTerrain, type TerrainGrid } from "./game/terrainHeight";
import { parseTrees } from "./game/trees";
import { shadowCells } from "./shadows";
import { createTerrain } from "./terrain";
import { createTreeMeshes } from "./trees";
import type { SourceEntry } from "./ui/sources";

/** x, y, z, heading */
export type Pose = [number, number, number, number];

export interface Manifest {
  extent: number;
  terrain: TerrainGrid;
  spawn: { player: Pose; car: Pose };
  files: Record<"terrain" | "ground" | "buildings" | "trees" | "collision", string> & {
    roads?: string;
  };
  /** Credits of every dataset of the slice, shown in the sources dialog (REQ-009). */
  attribution: SourceEntry[];
}

/** The loaded files of the slice, named as in Manifest.files. */
export interface WorldAssets {
  terrain: ArrayBuffer;
  ground: Texture;
  buildings: Group;
  trees: ArrayBuffer;
  collision: ArrayBuffer;
}

/** Sets the materials and returns the building meshes. Their shadows come from shadowCells. */
function prepareBuildings(scene: Group): Mesh[] {
  const plaster = new MeshStandardMaterial({ color: 0xe9e3d6, roughness: 1 });
  const roof = new MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const meshes: Mesh[] = [];
  scene.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    if (part.geometry.index) {
      const indexed = part.geometry;
      part.geometry = indexed.toNonIndexed();
      indexed.dispose();
    }
    part.geometry.computeVertexNormals();
    part.material = part.geometry.hasAttribute("color") ? roof : plaster;
    part.receiveShadow = true;
    meshes.push(part);
  });
  return meshes;
}

/** Builds the scene group, the height lookup and the collider from the loaded slice. */
export function buildWorld(manifest: Manifest, assets: WorldAssets) {
  const field = parseTerrain(manifest.terrain, assets.terrain);
  const groundAt = (x: number, z: number) => heightAt(field, x, z);
  const trees = parseTrees(assets.trees);
  const rings = parseCollision(assets.collision);
  assets.ground.colorSpace = SRGBColorSpace;
  assets.ground.anisotropy = 4;
  const buildings = prepareBuildings(assets.buildings);
  const group = new Group();
  const forest = createTreeMeshes(trees, groundAt);
  const terrain = createTerrain(field, assets.ground, manifest.extent);
  group.add(terrain, assets.buildings, ...forest.meshes, ...shadowCells(buildings));
  return {
    group,
    heightAt: groundAt,
    updateTreeLod: forest.updateLod,
    collider: createCollider(rings, trees),
    carGrid: createWorldCarGrid(rings, trees),
    spawn: manifest.spawn.player,
    carSpawn: manifest.spawn.car,
    attribution: manifest.attribution,
    /** The drawn parts by kind, for the profiling run (tests/perf). */
    layers: { terrain, buildings: assets.buildings, trees: forest.meshes },
  };
}
