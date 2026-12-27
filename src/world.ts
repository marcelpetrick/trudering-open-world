// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Camera,
  type Texture,
} from "three";
import { createWorldCarGrid } from "./car/collision";
import { createCollider, parseCollision } from "./game/collision";
import { heightAt, parseTerrain, type TerrainGrid } from "./game/terrainHeight";
import { parseTrees } from "./game/trees";
import { fitsBounds, readWorldArea, type WorldShape } from "./game/worldArea";
import { lookTextureCredits } from "./look/credits";
import { allAtOnce } from "./guard/steps";
import type { FileChecks } from "./guard/worldFetch";
import type { GroundTiles } from "./look/format2";
import { buildLook, type LookAssets } from "./look/world";
import { shadowCells } from "./shadows";
import { createTerrain } from "./terrain";
import { createTreeMeshes } from "./trees";
import { createBushRecords } from "./trees/instances";
import type { TreeTextures } from "./trees/textures";
import type { SourceEntry } from "./ui/sources";

/** x, y, z, heading */
export type Pose = [number, number, number, number];

/** The yards of the three schools (REQ-018), as pipeline/yards.py names them. */
export type YardName = "yardTurner" | "yardMarkgraf" | "yardFeldberg";

export interface Manifest extends WorldShape {
  /** 2 adds ground tiles, the land-class mask and split tree classes (src/look/format2.ts). */
  format?: number;
  groundTiles?: GroundTiles;
  terrain: TerrainGrid;
  spawn: { player: Pose; car: Pose };
  files: Record<"terrain" | "ground" | "buildings" | "trees" | "collision", string> &
    Partial<
      Record<"landclass" | "treeClasses" | "roads" | "streetlife" | "sports" | YardName, string>
    >;
  /** The size and the hash of each file, by its name (REQ-080). */
  fileChecks?: FileChecks;
  /** The middle of the sports ground (REQ-069). */
  sports?: { x: number; z: number };
  /** The middle of each school yard; an older world has none. */
  yards?: Partial<Record<YardName, { x: number; z: number }>>;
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
  /** Format 2 extras for the look; without them the format 1 ground and plaster are used. */
  look?: LookAssets | undefined;
}

/** Sets the materials and returns the building meshes. Their shadows come from shadowCells. */
function prepareBuildings(scene: Group): Mesh[] {
  const plaster = new MeshStandardMaterial({ color: 0xe9e3d6, roughness: 1 });
  const roof = new MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const meshes: Mesh[] = [];
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const part = object as Mesh;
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

/** Builds the scene group, the height lookup and the collider from the loaded slice, in steps. */
export function* worldSteps(
  manifest: Manifest,
  assets: WorldAssets,
  {
    isVerge = () => true,
    treeTextures,
  }: {
    isVerge?: (x: number, z: number) => boolean;
    treeTextures?: TreeTextures;
  } = {},
) {
  const area = readWorldArea(manifest);
  const field = parseTerrain(manifest.terrain, assets.terrain);
  const groundAt = (x: number, z: number) => heightAt(field, x, z);
  yield;
  const trees = parseTrees(assets.trees);
  const rings = parseCollision(assets.collision);
  const collider = createCollider(rings, trees);
  yield;
  const bushes = createBushRecords(trees, (x, z, radius) => {
    if (!fitsBounds(area.bounds, x, z, radius)) return false;
    if (collider.insideFootprint(x, z) || collider.clearance(x, z, radius) < radius) return false;
    // Sample the centre and the perimeter so the crown stays clear of the pavement.
    const points: [number, number][] = [
      [x, z],
      [x - radius, z],
      [x + radius, z],
      [x, z - radius],
      [x, z + radius],
    ];
    return points.every(([px, pz]) => isVerge(px, pz));
  });
  yield;
  assets.ground.colorSpace = SRGBColorSpace;
  assets.ground.anisotropy = 4;
  const look = assets.look
    ? yield* buildLook(field, area.bounds, assets.ground, assets.buildings, assets.look)
    : undefined;
  const buildings = look ? look.buildings : prepareBuildings(assets.buildings);
  const group = new Group();
  const plants = [...trees, ...bushes];
  const forest = createTreeMeshes(plants, groundAt, treeTextures);
  yield;
  const shadows = shadowCells(buildings);
  yield;
  // Format 1 culls its terrain tiles by hand (D-021); the look's patches cull per level.
  const terrain: Group & { updateVisibility?: (camera: Camera) => void } = look
    ? look.ground
    : createTerrain(field, assets.ground, area.bounds);
  group.add(terrain, assets.buildings, ...forest.meshes, ...forest.woundMeshes, ...shadows);
  const carGrid = createWorldCarGrid(rings, trees);
  yield;
  return {
    group,
    area,
    heightAt: groundAt,
    bakeTreeImpostors: forest.bakeAtlas,
    updateTreeLod: forest.updateLod,
    /** The trees with a trunk, and the pose of a felled one by its row (REQ-059). */
    trees,
    setTreePose: forest.setPose,
    /** Draws the torn bark of a tree by its row (REQ-076). */
    setTreeWounds: forest.setWounds,
    loadTreeWounds: forest.loadWounds,
    collider,
    /** The outlines of the houses in the local frame, for the big map (REQ-063). */
    outlines: rings,
    carGrid,
    spawn: manifest.spawn.player,
    carSpawn: manifest.spawn.car,
    attribution: look ? [...manifest.attribution, ...lookTextureCredits] : manifest.attribution,
    look,
    /** What the airplane cannot fly through (REQ-057): the house triangles, trees and bushes. */
    solids: { houses: shadows.map(({ geometry }) => geometry), plants },
    /** The drawn parts by kind, for the profiling run (tests/perf). */
    layers: {
      terrain,
      buildings: assets.buildings,
      trees: [...forest.meshes, ...forest.woundMeshes],
    },
  };
}

/** The same in one go. */
export const buildWorld = (...of: Parameters<typeof worldSteps>) => allAtOnce(worldSteps(...of));
