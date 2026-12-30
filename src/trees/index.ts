// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Trees: seeded variants with leaf cards (geometry.ts), three levels of detail and impostors
 * beyond 250 m (impostor.ts). Each (variant, level) is one instanced mesh that holds the trees
 * of that level; updateLod sorts the trees again after the camera has moved 2 m, and moves only
 * those whose level changes (slots.ts, cells.ts). Squares of trees out of the view hold no slot of
 * the three levels; the impostors are one mesh that draws its squares in view (farTrees.ts). Trees within
 * 160 m cast dappled shadows through far-level stand-ins on the static shadow layer. The wounds of
 * hurt trees (REQ-076) are one more mesh (woundMesh.ts); the code that fills it loads in
 * idle time, or with the first hit (wounds.ts).
 */
import {
  Frustum,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Sphere,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";
import type { BufferGeometry, Camera, Material, Mesh } from "three";
import { STATIC_SHADOW_LAYER } from "../shadows";
import { FAR_STATE, sharedState, treeCells } from "./cells";
import { createTreeGeometry, trunkRings, type TrunkRings } from "./geometry";
import { createFarTrees } from "./farTrees";
import { bakeImpostors, createImpostorBake } from "./impostor";
import type { BakeRenderer } from "./impostor";
import { createTreeInstances } from "./instances";
import type { HeightAt, PlantRecord } from "./instances";
import { LOD_DISTANCES, REBIN_DISTANCE, SHADOW_DISTANCE, lodLevel } from "./lod";
import { createBakeMaterial, createFoliageDepthMaterial, createFoliageMaterial } from "./material";
import { createSlots, type Slots } from "./slots";
import type { TreeTextures } from "./textures";
import { treeVariants } from "./variants";
import { createWoundMesh, type Wounds } from "./woundMesh";
import type { createWounds, WoundTrees } from "./wounds";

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
      woundMeshes: [],
      updateLod: () => undefined,
      bakeAtlas: () => undefined,
      setPose: () => undefined,
      setWounds: () => Promise.resolve(),
      loadWounds: () => Promise.resolve(),
    };
  for (const texture of [textures.broadleaf, textures.conifer]) texture.colorSpace = SRGBColorSpace;
  const foliage = {
    broadleaf: createFoliageMaterial(textures.broadleaf, textures.detail),
    conifer: createFoliageMaterial(textures.conifer, textures.detail),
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
    return {
      meshes,
      shadow,
      far: geometries[2] as BufferGeometry,
      trunks: geometries.map(trunkRings),
    };
  });

  // Impostor slot = variant index: every variant is baked, so the slots stay fixed.
  const bake = createImpostorBake(
    levels.map(({ far }) => far),
    treeVariants.map((variant) => bakeMaterials[variant.foliage]),
  );
  const { mesh: impostors, slots: far, texture: rows } = createFarTrees(instances, bake);

  const used = levels.filter((_, index) => (counts[index] as number) > 0);
  const near = used.flatMap((level) => level.meshes);
  const shadows = used.map(({ shadow }) => shadow);
  const meshes: Mesh[] = [...near, impostors, ...shadows];
  const slotsOf = new Map<Mesh, Slots>(
    [...near, ...shadows].map((mesh) => [mesh, createSlots(mesh)]),
  );
  const holders = [...slotsOf.values(), far];
  const materials = [foliage.broadleaf, foliage.conifer, impostors.material as Material];
  const ready = textures.broadleaf.image !== null && textures.conifer.image !== null;
  for (const material of materials) material.visible = ready;
  const slots = (mesh: Mesh) => slotsOf.get(mesh) as Slots;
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
    /** The mesh level that shows the tree now (none out of view), and whether it casts a shadow. */
    lod: undefined as number | undefined,
    casts: false,
  }));
  const cells = treeCells(trees);
  /** Those of them that change with the view. Most squares are far, and show the same from every side. */
  let nearCells = cells;

  function sortTree(tree: (typeof trees)[number], eyes: readonly Vector3[], seen: boolean) {
    const { instance, sets } = tree;
    const { centre } = instance;
    // A loop without a list: a step sorts thousands of trees.
    let [away, across] = [Infinity, Infinity];
    for (const eye of eyes) {
      away = Math.min(away, eye.distanceTo(centre));
      across = Math.min(across, Math.hypot(centre.x - eye.x, centre.z - eye.z));
    }
    const level = lodLevel(away);
    const lod = seen || level === LOD_DISTANCES.length ? level : undefined;
    if (lod !== tree.lod) {
      if (tree.lod !== undefined) (sets.lods[tree.lod] as Slots).remove(instance);
      if (lod !== undefined) (sets.lods[lod] as Slots).add(instance);
      tree.lod = lod;
    }
    const casts = across < SHADOW_DISTANCE;
    if (casts === tree.casts) return;
    if (casts) sets.shadow.add(instance);
    else sets.shadow.remove(instance);
    tree.casts = casts;
  }
  let sorted: readonly Vector3[] | undefined;
  const projection = new Matrix4();
  const probe = new Sphere();
  /** Felled trees as they stood (REQ-059): the row in `records` and the first matrix. */
  const stood = new Map<number, Matrix4>();
  const woundMesh = createWoundMesh();
  woundMesh.material.visible = ready;
  const woundTrees: WoundTrees = {
    tree: (index) => {
      const { instance } = trees[index] as (typeof trees)[number];
      return { instance, stood: stood.get(index) ?? instance.matrix.clone() };
    },
    variants: treeVariants,
    trunk: (variant, level) => levels[variant]?.trunks[level] as TrunkRings,
  };
  let wounds: ReturnType<typeof createWounds> | undefined;
  /** The hurt trees that wait until the drawing is loaded. */
  const waiting: Wounds[] = [];
  /** Loads the drawing of the wounds, and draws the trees that wait for it. */
  async function loadWounds() {
    const { createWounds } = await import("./wounds");
    const drawing = (wounds ??= createWounds(woundMesh, woundTrees));
    for (const one of waiting.splice(0)) drawing.set(one);
  }

  return {
    meshes,
    /** The wounds of the hurt trees (REQ-076). */
    woundMeshes: [woundMesh],
    /**
     * Draws the wounds of a tree from now on; call it again when they have grown. Without the
     * drawing it loads it first. When that fails, the next call tries again and draws all of them.
     */
    setWounds: async (hurt: Wounds): Promise<void> => {
      if (wounds) {
        wounds.set(hurt);
        return;
      }
      waiting.push(hurt);
      await loadWounds();
    },
    /** Loads the drawing of the wounds ahead of the first hit. */
    loadWounds,
    /** Bakes far views during world setup, before drawing the scene or its shadows. */
    bakeAtlas: (renderer: BakeRenderer) => {
      if (!ready) return;
      bakeImpostors(renderer, bake);
      // All rows go to the graphics card now, so that later only single ones have to follow.
      rows.clearUpdateRanges();
      renderer.initTexture(rows);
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
      for (const holder of holders) holder.move(instance);
      wounds?.moved(index);
    },
    /**
     * Sorts the trees by distance to the place of the camera, and leaves out the near ones that
     * `view` does not see. Only squares that a limit or the edge of the view crosses cost time.
     * REQ-104: the views share the trees. With `others` beside `view` the nearest one gives the level,
     * and a tree is left out when none of them sees it.
     */
    updateLod: (camera: Vector3, view?: Camera, others: readonly Camera[] = []) => {
      const places = [camera, ...others.map(({ position }) => position)];
      const moved =
        sorted?.length !== places.length ||
        sorted.some((eye, i) => eye.distanceTo(places[i] as Vector3) >= REBIN_DISTANCE);
      // The first sort goes in the order of the records, so the slots start in that order.
      if (!sorted) for (const tree of trees) sortTree(tree, places, true);
      if (moved) sorted = places.map((place) => place.clone());
      const eyes = sorted as readonly Vector3[];
      wounds?.update(eyes, moved);
      const frustums = (view ? [view, ...others] : []).map((each) => {
        each.updateMatrixWorld();
        projection.multiplyMatrices(each.projectionMatrix, each.matrixWorldInverse);
        return new Frustum().setFromProjectionMatrix(projection);
      });
      for (const cell of moved ? cells : nearCells) {
        const state = moved ? sharedState(cell, eyes) : cell.state;
        // It stays far: whether it is in view changes nothing.
        if (state === FAR_STATE && cell.state === FAR_STATE) continue;
        probe.set(cell.centre, cell.extent);
        const seen = !view || frustums.some((frustum) => frustum.intersectsSphere(probe));
        const same = state !== undefined && state === cell.state;
        const turned = seen !== cell.seen;
        cell.seen = seen;
        cell.state = state;
        if (turned || (moved && !same)) for (const tree of cell.plants) sortTree(tree, eyes, seen);
      }
      if (moved) nearCells = cells.filter(({ state }) => state !== FAR_STATE);
    },
  };
}
