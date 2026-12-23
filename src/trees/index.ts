// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Trees: seeded variants with leaf cards (geometry.ts), three levels of detail and impostors
 * beyond 250 m (impostor.ts). Each (variant, level) is one instanced mesh that holds the trees
 * of that level; updateLod sorts the trees again after the camera has moved 2 m. Trees within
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
import { createTreeGeometry } from "./geometry";
import { bakeImpostors, createImpostorBake, createImpostorMesh } from "./impostor";
import type { BakeRenderer } from "./impostor";
import { createTreeInstances } from "./instances";
import type { HeightAt, PlantRecord, TreeInstance } from "./instances";
import { REBIN_DISTANCE, SHADOW_DISTANCE, lodLevel } from "./lod";
import { createBakeMaterial, createFoliageDepthMaterial, createFoliageMaterial } from "./material";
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

/** Uploads the range of slots changed since the preceding sort. */
function upload(attribute: BufferAttribute, start: number, end: number) {
  attribute.addUpdateRange(start * attribute.itemSize, (end - start) * attribute.itemSize);
  attribute.needsUpdate = true;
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
  const slots = impostors.geometry.getAttribute("treeVariant") as BufferAttribute;

  const used = levels.filter((_, index) => (counts[index] as number) > 0);
  const drawn = [...used.flatMap((level) => level.meshes), impostors];
  const meshes = [...drawn, ...used.map(({ shadow }) => shadow)];
  const contents = new Map(
    meshes.map((mesh) => [mesh, { plants: [] as TreeInstance[], start: Infinity, end: 0 }]),
  );
  function place(mesh: InstancedMesh, instance: TreeInstance) {
    const bucket = contents.get(mesh);
    if (!bucket) throw new Error("Tree mesh without a bucket");
    const slot = mesh.count++;
    if (bucket.plants[slot] === instance) return;
    bucket.plants[slot] = instance;
    bucket.start = Math.min(bucket.start, slot);
    bucket.end = slot + 1;
    mesh.setMatrixAt(slot, instance.matrix);
    mesh.setColorAt(slot, instance.colour);
    if (mesh === impostors) slots.setX(slot, instance.variant);
  }
  const materials = [foliage.broadleaf, foliage.conifer, impostors.material as Material];
  const ready = textures.broadleaf.image !== null && textures.conifer.image !== null;
  for (const material of materials) material.visible = ready;
  // Every instance has a known variant (pickVariant), so its level set exists.
  type Level = (typeof levels)[number];
  const trees = instances.map((instance) => ({
    instance,
    level: levels[instance.variant] as Level,
  }));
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
      for (const [mesh, { plants }] of contents) {
        // Slots behind the drawn ones keep their tree too, and a later sort relies on that.
        for (let slot = plants.indexOf(instance); slot >= 0;) {
          mesh.setMatrixAt(slot, instance.matrix);
          upload(mesh.instanceMatrix, slot, slot + 1);
          slot = plants.indexOf(instance, slot + 1);
        }
      }
    },
    /** Sorts the trees by distance to the camera. */
    updateLod: (camera: Vector3) => {
      if (sorted && sorted.distanceTo(camera) < REBIN_DISTANCE) return;
      sorted = camera.clone();
      for (const mesh of meshes) mesh.count = 0;
      for (const { instance, level } of trees) {
        const lod = lodLevel(camera.distanceTo(instance.centre));
        if (lod === 3) {
          place(impostors, instance);
        } else {
          place(level.meshes[lod] as InstancedMesh, instance);
        }
        const across = Math.hypot(instance.centre.x - camera.x, instance.centre.z - camera.z);
        if (across < SHADOW_DISTANCE) place(level.shadow, instance);
      }
      for (const [mesh, bucket] of contents) {
        mesh.visible = mesh.count > 0;
        if (bucket.end === 0) continue;
        upload(mesh.instanceMatrix, bucket.start, bucket.end);
        upload(mesh.instanceColor as BufferAttribute, bucket.start, bucket.end);
        if (mesh === impostors) upload(slots, bucket.start, bucket.end);
        bucket.start = Infinity;
        bucket.end = 0;
      }
    },
  };
}
