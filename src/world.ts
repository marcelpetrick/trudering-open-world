// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createCollider, parseCollision } from "./game/collision";
import { heightAt, parseTerrain, type TerrainGrid } from "./game/terrainHeight";
import { parseTrees, type Tree } from "./game/trees";
import { createTerrain } from "./terrain";

export interface Manifest {
  extent: number;
  terrain: TerrainGrid;
  /** x, y, z, heading */
  spawn: { player: [number, number, number, number] };
  files: Record<"terrain" | "ground" | "buildings" | "trees" | "collision", string>;
}

/** The loaded files of the slice, named as in Manifest.files. */
export interface WorldAssets {
  terrain: ArrayBuffer;
  ground: Texture;
  buildings: Group;
  trees: ArrayBuffer;
  collision: ArrayBuffer;
}

function prepareBuildings(scene: Group) {
  const plaster = new MeshStandardMaterial({ color: 0xe9e3d6, roughness: 1 });
  const roof = new MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  scene.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    if (part.geometry.index) {
      const indexed = part.geometry;
      part.geometry = indexed.toNonIndexed();
      indexed.dispose();
    }
    part.geometry.computeVertexNormals();
    part.material = part.geometry.hasAttribute("color") ? roof : plaster;
    part.castShadow = true;
    part.receiveShadow = true;
  });
}

function paintGeometry(geometry: BufferGeometry, color: Color) {
  const count = geometry.getAttribute("position").count;
  const colors = new Float32BufferAttribute(new Float32Array(count * 3), 3);
  for (let vertex = 0; vertex < count; vertex++) {
    colors.setXYZ(vertex, color.r, color.g, color.b);
  }
  geometry.setAttribute("color", colors);
  return geometry;
}

function createTrees(trees: readonly Tree[], groundAt: (x: number, z: number) => number) {
  const cone = new ConeGeometry(0.23, 1, 7).translate(0, 0.5, 0);
  const crown = new SphereGeometry(1, 7, 5).scale(0.33, 0.36, 0.33).translate(0, 0.64, 0);
  const trunk = new CylinderGeometry(0.025, 0.045, 0.55, 5).translate(0, 0.275, 0);
  const broadleaf = mergeGeometries([
    paintGeometry(crown, new Color(0x577848)),
    paintGeometry(trunk, new Color(0x6a5240)),
  ]);
  const counts: [number, number] = [0, 0];
  for (const tree of trees) counts[tree.kind]++;
  const meshes: [InstancedMesh, InstancedMesh] = [
    new InstancedMesh(
      cone,
      new MeshStandardMaterial({ color: 0x34563d, flatShading: true }),
      counts[0],
    ),
    new InstancedMesh(
      broadleaf,
      new MeshStandardMaterial({ vertexColors: true, flatShading: true }),
      counts[1],
    ),
  ];
  const next: [number, number] = [0, 0];
  const pose = new Object3D();
  trees.forEach((tree, index) => {
    pose.position.set(tree.x, groundAt(tree.x, tree.z), tree.z);
    pose.scale.setScalar(tree.height);
    pose.rotation.y = index * 2.4;
    pose.updateMatrix();
    meshes[tree.kind].setMatrixAt(next[tree.kind]++, pose.matrix);
  });
  for (const mesh of meshes) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  return meshes;
}

/** Builds the scene group, the height lookup and the collider from the loaded slice. */
export function buildWorld(manifest: Manifest, assets: WorldAssets) {
  const field = parseTerrain(manifest.terrain, assets.terrain);
  const groundAt = (x: number, z: number) => heightAt(field, x, z);
  const trees = parseTrees(assets.trees);
  assets.ground.colorSpace = SRGBColorSpace;
  assets.ground.anisotropy = 4;
  prepareBuildings(assets.buildings);
  const group = new Group();
  group.add(
    createTerrain(field, assets.ground, manifest.extent),
    assets.buildings,
    ...createTrees(trees, groundAt),
  );
  return {
    group,
    heightAt: groundAt,
    collider: createCollider(parseCollision(assets.collision), trees),
    spawn: manifest.spawn.player,
  };
}
