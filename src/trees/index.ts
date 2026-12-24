// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Trees: seeded variants with leaf cards (geometry.ts), three levels of detail and impostors
 * beyond 250 m (impostor.ts). Each (variant, level) is one instanced mesh that holds the trees
 * of that level; updateLod sorts the trees again after the camera has moved 2 m, and moves only
 * those whose level changes (slots.ts, cells.ts). Trees within
 * 160 m cast dappled shadows through far-level stand-ins on the static shadow layer.
 */
import {
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";
import type { BufferAttribute, BufferGeometry, Material } from "three";
import { STATIC_SHADOW_LAYER } from "../shadows";
import { sharedState, treeCells } from "./cells";
import { createTreeGeometry } from "./geometry";
import { bakeImpostors, createImpostorBake, createImpostorMesh } from "./impostor";
import type { BakeRenderer } from "./impostor";
import { createTreeInstances } from "./instances";
import type { HeightAt, PlantRecord } from "./instances";
import { REBIN_DISTANCE, SHADOW_DISTANCE, lodLevel } from "./lod";
import { createBakeMaterial, createFoliageDepthMaterial, createFoliageMaterial } from "./material";
import { createSlots, type Slots } from "./slots";
import type { TreeTextures } from "./textures";
import { treeVariants } from "./variants";

export type { TreeRecord } from "./instances";
export { update } from "./wind";

function bucket(geometry: BufferGeometry, material: Material, capacity: number, name: string) {
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.visible = false;
  // The meshes hold trees all around the camera; the level sort replaces culling.
  mesh.frustumCulled = false;
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  return mesh;
}

export function createTreeMeshes(
  records: readonly PlantRecord[],
  heightAt: HeightAt,
  textures: TreeTextures = { broadleaf: new Texture(), conifer: new Texture() },
) {
  const instances = createTreeInstances(records, heightAt);
  if (instances.length === 0)
    return {
      meshes: [],
      updateLod: () => undefined,
      bakeAtlas: () => undefined,
      setPose: () => undefined,
    };
  for (const texture of [textures.broadleaf, textures.conifer]) texture.colorSpace = SRGBColorSpace;
  const foliage = {
    broadleaf: createFoliageMaterial(textures.broadleaf),
    conifer: createFoliageMaterial(textures.conifer),
  };
  const depth = {
    broadleaf: createFoliageDepthMaterial(textures.broadleaf),
    conifer: createFoliageDepthMaterial(textures.conifer),
  };
  const bakeMaterials = {
    broadleaf: createBakeMaterial(textures.broadleaf),
    conifer: createBakeMaterial(textures.conifer),
  };

  const counts = treeVariants.map(
    (_, variant) => instances.filter((instance) => instance.variant === variant).length,
  );
  const levels = treeVariants.map((variant, index) => {
    const geometries = ([0, 1, 2] as const).map((lod) => createTreeGeometry(index, lod));
    const material = foliage[variant.foliage];
    const capacity = counts[index] as number;
    const meshes = geometries.map((geometry, lod) => {
      const mesh = bucket(geometry, material, capacity, `${variant.name} lod${lod}`);
      mesh.receiveShadow = true;
      return mesh;
    });
    const shadow = bucket(
      geometries[2] as BufferGeometry,
      material,
      capacity,
      `${variant.name} shadow`,
    );
    shadow.layers.set(STATIC_SHADOW_LAYER);
    shadow.castShadow = true;
    shadow.customDepthMaterial = depth[variant.foliage];
    return { meshes, shadow, far: geometries[2] as BufferGeometry };
  });

  // Impostor slot = variant index: every variant is baked, so the slots stay fixed.
  const bake = createImpostorBake(
    levels.map(({ far }) => far),
    treeVariants.map((variant) => bakeMaterials[variant.foliage]),
  );
  const impostors = createImpostorMesh(instances.length, bake);
  const variants = impostors.geometry.getAttribute("treeVariant") as BufferAttribute;

  const used = levels.filter((_, index) => (counts[index] as number) > 0);
  const drawn = [...used.flatMap((level) => level.meshes), impostors];
  const meshes = [...drawn, ...used.map(({ shadow }) => shadow)];
  const slotsOf = new Map(
    meshes.map((mesh) => [mesh, createSlots(mesh, mesh === impostors ? variants : undefined)]),
  );
  const materials = [foliage.broadleaf, foliage.conifer, impostors.material as Material];
  const ready = textures.broadleaf.image !== null && textures.conifer.image !== null;
  for (const material of materials) material.visible = ready;
  const slots = (mesh: InstancedMesh | undefined) => slotsOf.get(mesh as InstancedMesh) as Slots;
  const far = slots(impostors);
  // Every instance has a known variant (pickVariant), so its level set exists.
  const sets = levels.map((level, index) =>
    counts[index]
      ? { lods: [...level.meshes.map(slots), far], shadow: slots(level.shadow) }
      : undefined,
  );
  type Sets = NonNullable<(typeof sets)[number]>;
  const trees = instances.map((instance) => ({
    instance,
    sets: sets[instance.variant] as Sets,
    /** The mesh level that shows the tree now, and whether it casts a shadow. */
    lod: undefined as number | undefined,
    casts: false,
  }));
  const cells = treeCells(trees);

  function sortTree(tree: (typeof trees)[number], camera: Vector3) {
    const { instance, sets } = tree;
    const { centre } = instance;
    const lod = lodLevel(camera.distanceTo(centre));
    if (lod !== tree.lod) {
      if (tree.lod !== undefined) (sets.lods[tree.lod] as Slots).remove(instance);
      (sets.lods[lod] as Slots).add(instance);
      tree.lod = lod;
    }
    const casts = Math.hypot(centre.x - camera.x, centre.z - camera.z) < SHADOW_DISTANCE;
    if (casts === tree.casts) return;
    if (casts) sets.shadow.add(instance);
    else sets.shadow.remove(instance);
    tree.casts = casts;
  }
  let sorted: Vector3 | undefined;
  /** Felled trees as they stood (REQ-059): the row in `records` and the first matrix. */
  const stood = new Map<number, Matrix4>();

  return {
    meshes,
    /** Bakes far views during world setup, before drawing the scene or its shadows. */
    bakeAtlas: (renderer: BakeRenderer) => {
      if (ready) bakeImpostors(renderer, bake);
    },
    /**
     * Moves a felled tree (REQ-059) by `pose` from where it stood, in the slots that show it now
     * and in every later sort. It keeps its level of detail and its draw calls.
     */
    setPose: (index: number, pose: Matrix4) => {
      const { instance } = trees[index] as (typeof trees)[number];
      const first = stood.get(index) ?? instance.matrix.clone();
      stood.set(index, first);
      instance.matrix.multiplyMatrices(pose, first);
      for (const mesh of meshes) slots(mesh).move(instance);
    },
    /** Sorts the trees by distance to the camera; only squares that a limit crosses cost time. */
    updateLod: (camera: Vector3) => {
      if (sorted && sorted.distanceTo(camera) < REBIN_DISTANCE) return;
      // The first sort goes in the order of the records, so the slots start in that order.
      if (!sorted) for (const tree of trees) sortTree(tree, camera);
      sorted = camera.clone();
      for (const cell of cells) {
        const state = sharedState(cell, camera);
        if (state !== undefined && state === cell.state) continue;
        for (const tree of cell.plants) sortTree(tree, camera);
        cell.state = state;
      }
    },
  };
}
